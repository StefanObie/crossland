-- Changing an address name (#103, ADR 0004): who may, what is refused, and
-- who can find what an old one belonged to.
--
-- Association A has two Organizations, High with League 1 and League 2, and
-- Club with a League of its own. Association B shares some of their names.

begin;
create extension if not exists pgtap with schema extensions;

select plan(60);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000001030a', 'association-admin@change.test'),
  ('00000000-0000-0000-0000-00000001030b', 'high-admin@change.test'),
  ('00000000-0000-0000-0000-00000001030c', 'club-admin@change.test'),
  ('00000000-0000-0000-0000-00000001030d', 'official@change.test'),
  ('00000000-0000-0000-0000-00000001030e', 'other-admin@change.test'),
  ('00000000-0000-0000-0000-00000001030f', 'member@change.test');

insert into association (id, name, sport) overriding system value values
  (1031, 'Change Test North', 'biathlon'),
  (1032, 'Change Test South', 'biathlon');
-- Swapped for ones with known ids.
delete from organization where association_id in (1031, 1032);
insert into organization (id, association_id, name) overriding system value values
  (10311, 1031, 'Fictional High'),
  (10312, 1031, 'Imaginary Club'),
  (10321, 1032, 'Fictional High');
insert into league (id, name, league_date, season, association_id, organization_id)
overriding system value values
  (103111, 'League 1', '2027-03-06', 2027, 1031, 10311),
  (103112, 'League 1', '2027-03-06', 2027, 1031, 10311),
  (103121, 'League 1', '2027-03-06', 2027, 1031, 10312);

insert into association_admin (association_id, user_id) values
  (1031, '00000000-0000-0000-0000-00000001030a'),
  (1032, '00000000-0000-0000-0000-00000001030e');
insert into organization_member (organization_id, user_id, is_admin) values
  (10311, '00000000-0000-0000-0000-00000001030b', true),
  (10312, '00000000-0000-0000-0000-00000001030c', true),
  (10311, '00000000-0000-0000-0000-00000001030d', false),
  (10311, '00000000-0000-0000-0000-00000001030f', false);
insert into league_team_member (league_id, user_id, role) values
  (103111, '00000000-0000-0000-0000-00000001030d', 'official');

---------------------------------------------------------------------------
-- An Association Admin changes any of the three.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001030a", "role": "authenticated", "email": "association-admin@change.test"}';

select is(
  public.change_address('association', 1031, '  Change: NORTH two! '),
  'change-north-two',
  'an Association Admin changes the Association''s, tidied like a Results slug'
);
select is(
  public.change_address('organization', 10311, 'The High'),
  'the-high',
  'and an Organization''s, without being a Member there'
);
select is(
  public.change_address('league', 103111, 'Final 2027-03-06'),
  'final-2027-03-06',
  'and a League''s, with its date at the end'
);
select results_eq(
  $$ select a.address_name, o.address_name, l.address_name
     from league l
     join organization o on o.id = l.organization_id
     join association a on a.id = o.association_id
     where l.id = 103111 $$,
  $$ values ('change-north-two', 'the-high', 'final-2027-03-06') $$,
  'all three are saved'
);
select results_eq(
  $$ select association_id, organization_id, league_id, address_name from old_address
     where association_id = 1031 order by id $$,
  $$ values (1031, null::integer, null::integer, 'change-test-north'),
            (1031, 10311, null, 'fictional-high'),
            (1031, 10311, 103111, 'league-1-2027-03-06') $$,
  'each old one is kept, with what it belonged to'
);
select results_eq(
  $$ select association_id, organization_id, league_id, actor, before, after
     from audit_log where entity = 'address_name' and action = 'change'
     order by before ->> 'address_name' $$,
  $$ values
    (1031, null::integer, null::integer, 'association-admin@change.test',
      '{"address_name": "change-test-north"}'::jsonb, '{"address_name": "change-north-two"}'::jsonb),
    (1031, 10311, null, 'association-admin@change.test',
      '{"address_name": "fictional-high"}', '{"address_name": "the-high"}'),
    (null, null, 103111, 'association-admin@change.test',
      '{"address_name": "league-1-2027-03-06"}', '{"address_name": "final-2027-03-06"}') $$,
  'each change is in the audit log'
);

select is(
  public.change_address('organization', 10311, 'the-high'), 'the-high',
  'saving the one it already has is not an error'
);
select is(
  (select count(*)::integer from old_address where association_id = 1031), 3,
  'and makes no old address'
);
select is(
  (select count(*)::integer from audit_log where entity = 'address_name'), 3,
  'or audit entry'
);

-- A second change, then back to the first.
select lives_ok(
  $$ select public.change_address('organization', 10311, 'High School') $$,
  'an address is changed a second time'
);
select results_eq(
  $$ select address_name from old_address
     where organization_id = 10311 and league_id is null order by id $$,
  $$ values ('fictional-high'), ('the-high') $$,
  'and both old ones now belong to the same Organization'
);
select is(
  public.change_address('organization', 10311, 'Fictional High'), 'fictional-high',
  'changing back to an old one is allowed'
);
select results_eq(
  $$ select address_name from old_address
     where organization_id = 10311 and league_id is null order by id $$,
  $$ values ('the-high'), ('high-school') $$,
  'it is then no longer an old one'
);

---------------------------------------------------------------------------
-- What is refused, with nothing saved.
---------------------------------------------------------------------------

select throws_ok(
  $$ select public.change_address('association', 1031, 'Change Test South') $$,
  '23505', 'That address is already taken. Choose another one.',
  'an address that another Association has is refused'
);
select throws_ok(
  $$ select public.change_address('association', 1031, 'Results') $$,
  '23505', 'The app keeps that address for its own pages. Choose another one.',
  'one that is kept for the app''s pages is refused'
);
select lives_ok(
  $$ select public.change_address('organization', 10312, 'Results') $$,
  'which only holds for an Association'
);
select throws_ok(
  $$ select public.change_address('organization', 10312, 'fictional-high') $$,
  '23505', 'That address is already taken. Choose another one.',
  'an Organization can''t take the address of another one in its Association'
);
select throws_ok(
  $$ select public.change_address('organization', 10312, 'the-high') $$,
  '23505', 'That address is already taken. Choose another one.',
  'or an old address of another one, with the same message'
);
select throws_ok(
  $$ select public.change_address('league', 103111, 'League 1 2027-03-06-2') $$,
  '22023', 'A league''s address has to end in its date, 2027-03-06.',
  'a League''s can''t end in anything but its date'
);
select throws_ok(
  $$ select public.change_address('league', 103111, 'final') $$,
  '22023', 'A league''s address has to end in its date, 2027-03-06.',
  'or lose its date'
);
select throws_ok(
  $$ select public.change_address('league', 103111, 'final-2027-03-07') $$,
  '22023', 'A league''s address has to end in its date, 2027-03-06.',
  'or get another one'
);
select throws_ok(
  $$ select public.change_address('league', 103111, '2027-03-06') $$,
  '22023', 'A league''s address has to end in its date, 2027-03-06.',
  'or be only its date'
);
select throws_ok(
  $$ select public.change_address('league', 103112, 'final-2027-03-06') $$,
  '23505', 'That address is already taken. Choose another one.',
  'a League can''t take the address of another one in its Organization'
);
select throws_ok(
  $$ select public.change_address('league', 103112, 'league-1-2027-03-06') $$,
  '23505', 'That address is already taken. Choose another one.',
  'or an old address of another one'
);
select throws_ok(
  $$ select public.change_address('association', 1031, '!?') $$,
  '22023', 'Use 1 to 80 letters, digits and hyphens.',
  'one without a letter or digit is refused'
);
select throws_ok(
  $$ select public.change_address('association', 1031, null) $$,
  '22023', 'Use 1 to 80 letters, digits and hyphens.',
  'and none at all'
);
select throws_ok(
  $$ select public.change_address('association', 1031, repeat('a', 81)) $$,
  '22023', 'Use 1 to 80 letters, digits and hyphens.',
  'one that is too long is refused, not cut short'
);
select throws_ok(
  $$ select public.change_address('team', 1031, 'anything') $$,
  '22023', null, 'only an Association, Organization or League has an address'
);
select results_eq(
  $$ select a.address_name, o.address_name, l.address_name
     from league l
     join organization o on o.id = l.organization_id
     join association a on a.id = o.association_id
     where l.id in (103111, 103112) order by l.id $$,
  $$ values ('change-north-two', 'fictional-high', 'final-2027-03-06'),
            ('change-north-two', 'fictional-high', 'league-1-2027-03-06-2') $$,
  'nothing that was refused is saved'
);

-- One with a counter after its date, which only the database gives out.
select lives_ok(
  $$ select public.change_address('league', 103112, 'heats-2027-03-06') $$,
  'a League whose address has a counter gets another one'
);
select is(
  public.change_address('league', 103112, 'league-1-2027-03-06-2'), 'league-1-2027-03-06-2',
  'and can change back to the one with the counter'
);

---------------------------------------------------------------------------
-- An Organization Admin: their own Organization and its Leagues only.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001030b", "role": "authenticated", "email": "high-admin@change.test"}';

select is(
  public.change_address('organization', 10311, 'High'), 'high',
  'an Organization Admin changes their own Organization''s'
);
select is(
  public.change_address('league', 103111, 'league-1-2027-03-06'), 'league-1-2027-03-06',
  'and its Leagues'''
);
select throws_ok(
  $$ select public.change_address('association', 1031, 'hijacked') $$,
  '42501', 'Only an Admin can change this address.', 'but not the Association''s'
);
select throws_ok(
  $$ select public.change_address('organization', 10312, 'hijacked') $$,
  '42501', 'Only an Admin can change this address.', 'or another Organization''s'
);
select throws_ok(
  $$ select public.change_address('league', 103121, 'hijacked-2027-03-06') $$,
  '42501', 'Only an Admin can change this address.', 'or another Organization''s League''s'
);
select throws_ok(
  $$ update league set address_name = 'hijacked-2027-03-06' where id = 103111 $$,
  'P0001', 'A league''s address name can only be changed by change_address',
  'nor can they go around the function'
);
select throws_ok(
  $$ insert into old_address (association_id, organization_id, address_name) values (1031, 10311, 'mine') $$,
  '42501', null, 'or claim an old address'
);
select throws_ok(
  $$ update old_address set organization_id = 10311 $$,
  '42501', null, 'or take one over'
);
select throws_ok(
  $$ delete from old_address $$, '42501', null, 'or free one'
);

---------------------------------------------------------------------------
-- Everyone else is refused, the same way as for one that doesn't exist.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001030d", "role": "authenticated", "email": "official@change.test"}';

select throws_ok(
  $$ select public.change_address('league', 103111, 'hijacked-2027-03-06') $$,
  '42501', 'Only an Admin can change this address.', 'an Official can''t change their League''s'
);
select throws_ok(
  $$ select public.change_address('organization', 10311, 'hijacked') $$,
  '42501', 'Only an Admin can change this address.', 'or their Organization''s'
);
select results_eq(
  $$ select address_name from old_address where league_id is not null order by address_name $$,
  $$ values ('final-2027-03-06') $$,
  'an Official finds the old address of the League they are on, and of no other'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001030f", "role": "authenticated", "email": "member@change.test"}';

select throws_ok(
  $$ select public.change_address('organization', 10311, 'hijacked') $$,
  '42501', 'Only an Admin can change this address.', 'a Member can''t change their Organization''s'
);
select results_eq(
  $$ select address_name from old_address where league_id is null order by address_name $$,
  $$ values ('change-test-north'), ('fictional-high'), ('high-school'), ('imaginary-club'), ('the-high') $$,
  'a Member finds the old addresses of the Association and its Organizations'
);
select is_empty(
  $$ select address_name from old_address where league_id is not null $$,
  'but not those of a League they have no Role on'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001030c", "role": "authenticated", "email": "club-admin@change.test"}';

select is_empty(
  $$ select address_name from old_address where league_id is not null $$,
  'nor does an Admin of another Organization'
);
select throws_ok(
  $$ select public.change_address('organization', 10311, 'hijacked') $$,
  '42501', 'Only an Admin can change this address.', 'who can''t change it either'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001030e", "role": "authenticated", "email": "other-admin@change.test"}';

select is_empty(
  $$ select address_name from old_address $$,
  'an Admin of another Association finds no old address at all'
);
select throws_ok(
  $$ select public.change_address('association', 1031, 'hijacked') $$,
  '42501', 'Only an Admin can change this address.', 'and can''t change the Association''s'
);
select throws_ok(
  $$ select public.change_address('organization', 10311, 'hijacked') $$,
  '42501', 'Only an Admin can change this address.', 'or its Organization''s'
);
select throws_ok(
  $$ select public.change_address('league', 103111, 'hijacked-2027-03-06') $$,
  '42501', 'Only an Admin can change this address.', 'or its League''s'
);
select throws_ok(
  $$ select public.change_address('league', 999999, 'hijacked-2027-03-06') $$,
  '42501', 'Only an Admin can change this address.', 'the same answer as for a League that doesn''t exist'
);
select throws_ok(
  $$ select public.change_address('association', 1032, 'Change Test North') $$,
  '23505', 'That address is already taken. Choose another one.',
  'an old address of another Association reads as taken, like one in use'
);
select is(
  public.change_address('organization', 10321, 'the-high'), 'the-high',
  'an old address elsewhere can be used, because it is not in the same place'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select throws_ok(
  $$ select public.change_address('association', 1031, 'hijacked') $$,
  '42501', null, 'anon: can''t change an address'
);
select throws_ok(
  $$ select address_name from old_address $$, '42501', null, 'anon: can''t read old addresses'
);

---------------------------------------------------------------------------
-- Something new never gets an old address in the same place.
---------------------------------------------------------------------------

reset role;

insert into association (name, sport) values ('Change Test North', 'biathlon');
select is(
  (select address_name from association where name = 'Change Test North' and id <> 1031),
  'change-test-north-2', 'a new Association never gets an old address of another one'
);
insert into organization (association_id, name) values (1031, 'The High'), (1032, 'High School');
select results_eq(
  $$ select address_name from organization where name in ('The High', 'High School') order by association_id $$,
  $$ values ('the-high-2'), ('high-school') $$,
  'nor does a new Organization in the same Association'
);
insert into league (name, league_date, season, association_id, organization_id) values
  ('Final', '2027-03-06', 2027, 1031, 10311),
  ('Final', '2027-03-06', 2027, 1031, 10312);
select results_eq(
  $$ select address_name from league where name = 'Final' order by organization_id $$,
  $$ values ('final-2027-03-06-2'), ('final-2027-03-06') $$,
  'nor does a new League in the same Organization'
);

select * from finish();
rollback;
