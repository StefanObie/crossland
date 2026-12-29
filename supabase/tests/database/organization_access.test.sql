-- Organizations inside an Association (#63).
--
-- Association A has an Admin and a plain Member; Association B has an
-- Admin; one more user belongs to no Association. Every Association starts
-- with one Organization of its own name. Association A gets a second one
-- halfway through (first_admin.test.sql has the way to add one), and its Admin
-- becomes Association Admin.

begin;
create extension if not exists pgtap with schema extensions;

select plan(35);

-- Fixtures, written as the table owner so RLS doesn't apply.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin-a@example.com'),
  ('00000000-0000-0000-0000-0000000000aa', 'member-a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'admin-b@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'nobody@example.com');

insert into association (id, name, sport) overriding system value values
  (971, 'Association A', 'biathlon'),
  (972, 'Association B', 'biathlon');

insert into organization_member (organization_id, user_id, is_admin)
select o.id, m.user_id::uuid, m.is_admin
from (values
  (971, '00000000-0000-0000-0000-00000000000a', true),
  (971, '00000000-0000-0000-0000-0000000000aa', false),
  (972, '00000000-0000-0000-0000-00000000000b', true)
) as m (association_id, user_id, is_admin)
join organization o using (association_id);

insert into league (id, name, league_date, season, association_id) overriding system value values
  (971, 'League A', '2026-01-01', 2026, 971),
  (972, 'League B', '2026-01-01', 2026, 972);

---------------------------------------------------------------------------
-- Every Association has one Organization, and its Leagues belong to it.
---------------------------------------------------------------------------

select results_eq(
  $$ select association_id, name from organization where association_id in (971, 972) order by 1 $$,
  $$ values (971, 'Association A'), (972, 'Association B') $$,
  'an Association gets one Organization with its name'
);
select is_empty(
  $$ select 1 from association a
     where (select array_agg(o.name) from organization o where o.association_id = a.id)
       is distinct from array[a.name] $$,
  'so does every Association that was already there'
);
select is_empty(
  $$ select 1 from league l
     where not exists (
       select 1 from organization o
       where o.id = l.organization_id and o.association_id = l.association_id
     ) $$,
  'every League belongs to an Organization of its own Association'
);
select throws_ok(
  $$ insert into organization (association_id, name) values (971, 'Association A') $$,
  '23505', null, 'an Organization''s name is unique within its Association'
);
select throws_ok(
  $$ insert into organization (association_id, name) values (971, '') $$,
  '23514', null, 'an Organization needs a name'
);

---------------------------------------------------------------------------
-- An Admin of Association A.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select results_eq(
  $$ select name from organization $$,
  $$ values ('Association A') $$,
  'an Admin reads their own Association''s Organizations only'
);
select throws_ok(
  $$ insert into organization (association_id, name) values (971, 'Sneaky') $$,
  '42501', null, 'an Admin can''t add an Organization'
);
select throws_ok(
  $$ update organization set name = 'Renamed' where association_id = 971 $$,
  '42501', null, 'an Admin can''t change an Organization'
);
select throws_ok(
  $$ delete from organization where association_id = 971 $$,
  '42501', null, 'an Admin can''t remove an Organization'
);
select results_eq(
  $$ insert into league (name, league_date, season, association_id)
     values ('League A2', '2026-02-01', 2026, 971)
     returning (select o.name from organization o where o.id = organization_id) $$,
  $$ values ('Association A') $$,
  'a new League gets the Association''s only Organization'
);

---------------------------------------------------------------------------
-- A Member of Association A who isn't an Admin.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000aa", "role": "authenticated"}';

select results_eq(
  $$ select name from organization $$,
  $$ values ('Association A') $$,
  'a Member reads their own Association''s Organizations only'
);
select is_empty(
  $$ select 1 from league $$,
  'reading an Organization doesn''t let a Member on no team read its Leagues'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id) values ('New', '2026-02-01', 2026, 971) $$,
  '42501', null, 'a Member who isn''t an Admin still can''t create a League'
);
select throws_ok(
  $$ insert into organization (association_id, name) values (971, 'Sneaky') $$,
  '42501', null, 'a Member can''t add an Organization'
);
select throws_ok(
  $$ update organization set name = 'Renamed' where association_id = 971 $$,
  '42501', null, 'a Member can''t change an Organization'
);
select throws_ok(
  $$ delete from organization where association_id = 971 $$,
  '42501', null, 'a Member can''t remove an Organization'
);

---------------------------------------------------------------------------
-- Someone with no membership, and someone who is signed out.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';

select is_empty($$ select 1 from organization $$, 'no membership: no Organizations');

reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select throws_ok($$ select 1 from organization $$, '42501', null, 'anon: no Organizations');
select throws_ok(
  $$ insert into organization (association_id, name) values (971, 'Sneaky') $$,
  '42501', null, 'anon can''t add an Organization'
);
select throws_ok(
  $$ update organization set name = 'Renamed' where association_id = 971 $$,
  '42501', null, 'anon can''t change an Organization'
);
select throws_ok(
  $$ delete from organization where association_id = 971 $$,
  '42501', null, 'anon can''t remove an Organization'
);

---------------------------------------------------------------------------
-- With a second Organization, a new League has to name its own.
---------------------------------------------------------------------------

reset role;

insert into organization (id, association_id, name) overriding system value values
  (979, 971, 'Fictional High');
insert into association_admin (association_id, user_id) values
  (971, '00000000-0000-0000-0000-00000000000a');

select lives_ok(
  $$ insert into organization (association_id, name) values (972, 'Fictional High') $$,
  'two Associations can each have an Organization of the same name'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id) values ('Unnamed', '2026-03-01', 2026, 971) $$,
  '22023', 'This association has more than one organization. Say which one hosts the league.',
  'the table owner has to name the Organization too'
);
select throws_ok(
  $$ update league set organization_id = 979 where id = 971 $$,
  'P0001', 'A league''s organization cannot be changed',
  'the database refuses to move a League to another Organization'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select throws_ok(
  $$ insert into league (name, league_date, season, association_id) values ('Unnamed', '2026-03-01', 2026, 971) $$,
  '22023', 'This association has more than one organization. Say which one hosts the league.',
  'creating a League without naming its Organization is refused'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id, organization_id) values ('Unnamed', '2026-03-01', 2026, 971, null) $$,
  '22023', 'This association has more than one organization. Say which one hosts the league.',
  'naming no Organization explicitly is refused as well'
);
select results_eq(
  $$ insert into league (name, league_date, season, association_id, organization_id)
     values ('Named', '2026-03-01', 2026, 971, 979)
     returning organization_id, results_slug $$,
  $$ values (979, 'fictional-high-named') $$,
  'a League that names its Organization belongs to it, and its address starts with that name'
);
select throws_ok(
  $$ update league set organization_id = 979 where id = 971 $$,
  'P0001', 'A league''s organization cannot be changed',
  'an Admin can''t move a League to another Organization'
);

---------------------------------------------------------------------------
-- An Admin of Association B can't reach Association A's Organizations.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';

select is_empty(
  $$ select 1 from organization where association_id = 971 $$,
  'a Member of another Association can''t read them'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id, organization_id) values ('Sneaky', '2026-03-01', 2026, 972, 979) $$,
  '42501', null, 'B''s Admin can''t create a League for an Organization of another Association'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id, organization_id) values ('Sneaky', '2026-03-01', 2026, 971, 979) $$,
  '42501', null, 'naming A''s Organization doesn''t let B''s Admin create a League in A'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id) values ('Sneaky', '2026-03-01', 2026, 971) $$,
  '42501', null, 'B''s Admin isn''t told that A has more than one Organization'
);
select throws_ok(
  $$ insert into organization (association_id, name) values (971, 'Sneaky') $$,
  '42501', null, 'B''s Admin can''t add an Organization to A'
);

---------------------------------------------------------------------------
-- An Association Admin uses the Leagues of every Organization.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select results_eq(
  $$ select name from league order by name $$,
  $$ values ('League A'), ('League A2'), ('Named') $$,
  'an Association Admin reads the Leagues of every Organization in their Association'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000aa", "role": "authenticated"}';

select is_empty(
  $$ select 1 from league $$,
  'a Member on no team still reads none of them'
);

reset role;

select * from finish();
rollback;
