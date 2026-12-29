-- Address names (#101): the database gives every Association, Organization and
-- League a readable name for its address (ADR 0004), whoever creates it and
-- however. Nobody can choose one for a new row, or change one other than with
-- change_address (change_address.test.sql).
--
-- Association A has an Admin in each of two Organizations and an Official;
-- Association B has an Admin. They share names on purpose.

begin;
create extension if not exists pgtap with schema extensions;

select plan(34);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000001010a', 'admin@address.test'),
  ('00000000-0000-0000-0000-00000001010b', 'other-admin@address.test'),
  ('00000000-0000-0000-0000-00000001010c', 'second-organization@address.test'),
  ('00000000-0000-0000-0000-00000001010f', 'official@address.test');

---------------------------------------------------------------------------
-- Associations: unique in the whole app, and never one of the app's pages.
---------------------------------------------------------------------------

insert into association (id, name, sport) overriding system value values
  (1011, 'Address Test North', 'biathlon'),
  (1012, 'Address  Test: NORTH!', 'biathlon'),
  (1013, '???', 'biathlon'),
  (1014, '!!!', 'biathlon'),
  (1015, 'Results', 'biathlon'),
  (1016, 'results', 'cross_country'),
  (1017, repeat('Long ', 30), 'biathlon');

select results_eq(
  $$ select address_name from association where id in (1011, 1012) order by id $$,
  $$ values ('address-test-north'), ('address-test-north-2') $$,
  'two Associations whose names read the same get different address names, even from one statement'
);
select results_eq(
  $$ select address_name from association where id in (1013, 1014) order by id $$,
  $$ values ('association'), ('association-2') $$,
  'an Association whose name has no letters or digits becomes "association"'
);
select results_eq(
  $$ select address_name from association where id in (1015, 1016) order by id $$,
  $$ values ('results-2'), ('results-3') $$,
  'an Association named Results doesn''t get the address of the results pages'
);
select is(
  (select address_name from association where id = 1017),
  repeat('long-', 15) || 'long',
  'a long name is cut to 80 characters, without a hyphen at the end'
);

insert into association (name, sport)
select reserved, 'biathlon' from unnest(array[
  'associations', 'auth', 'leagues', 'profile', 'results',
  'about', 'admin', 'api', 'athletes', 'contact', 'help', 'login', 'new', 'org',
  'privacy', 'register', 'settings', 'sign-in', 'sign-up', 'support', 'terms'
]) reserved;

select is_empty(
  $$ select reserved.name from association reserved
     join association other on other.address_name = reserved.name $$,
  'no Association gets a name that is kept for the app''s own pages'
);

---------------------------------------------------------------------------
-- Organizations: unique within their Association.
---------------------------------------------------------------------------

select results_eq(
  $$ select address_name from organization where association_id in (1011, 1013, 1015) order by association_id $$,
  $$ values ('address-test-north'), ('organization'), ('results') $$,
  'the Organization made along with an Association gets one from its own name, reserved or not'
);

insert into organization (id, association_id, name) overriding system value values
  (1021, 1011, 'Fictional High'),
  (1022, 1011, 'Fictional-High'),
  (1023, 1012, 'Fictional High');

select results_eq(
  $$ select address_name from organization where id in (1021, 1022, 1023) order by id $$,
  $$ values ('fictional-high'), ('fictional-high-2'), ('fictional-high') $$,
  'an Organization''s is unique within its Association, and may be used again in another'
);

---------------------------------------------------------------------------
-- Leagues: the name and the full date, unique within their Organization.
---------------------------------------------------------------------------

insert into league (id, name, league_date, season, association_id, organization_id)
overriding system value values
  (1031, 'League 1', '2027-03-06', 2027, 1011, 1021),
  (1032, 'League #1', '2027-03-06', 2027, 1011, 1021),
  (1033, 'League 1', '2027-03-06', 2027, 1011, 1021),
  (1034, 'League 1', '2028-03-04', 2028, 1011, 1021),
  (1035, 'League 1', '2027-03-06', 2027, 1011, 1022),
  (1036, '***', '2027-03-06', 2027, 1011, 1021),
  (1037, repeat('Long ', 30), '2027-03-06', 2027, 1011, 1021),
  (1038, repeat('Long ', 30), '2027-03-06', 2027, 1011, 1021);

select is(
  (select address_name from league where id = 1031),
  'league-1-2027-03-06',
  'a League''s holds its name and its full date'
);
select results_eq(
  $$ select address_name from league where id in (1032, 1033) order by id $$,
  $$ values ('league-1-2027-03-06-2'), ('league-1-2027-03-06-3') $$,
  'a League whose address name is taken gets a counter after the date'
);
select is(
  (select address_name from league where id = 1034),
  'league-1-2028-03-04',
  'a League with the same name on another date needs no counter'
);
select is(
  (select address_name from league where id = 1035),
  'league-1-2027-03-06',
  'another Organization can have a League with the same address name'
);
select is(
  (select address_name from league where id = 1036),
  'league-2027-03-06',
  'a League whose name has no letters or digits becomes "league" with the date'
);
select results_eq(
  $$ select address_name from league where id in (1037, 1038) order by id $$,
  $$ values (repeat('long-', 13) || 'long-2027-03-06'),
            (repeat('long-', 13) || 'lo-2027-03-06-2') $$,
  'a long name is cut short, never the date or the counter'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id, organization_id)
     values ('Dateless', null, 2027, 1011, 1021) $$,
  '23502', null, 'a League without a date is still refused'
);

---------------------------------------------------------------------------
-- What an address was made from can change, and the address stays.
---------------------------------------------------------------------------

update association set name = 'Address Test South' where id = 1011;
update organization set name = 'Imaginary High' where id = 1021;
update league set name = 'Final', league_date = '2027-04-10' where id = 1031;

select is(
  (select address_name from association where id = 1011),
  'address-test-north', 'renaming an Association keeps its address name'
);
select is(
  (select address_name from organization where id = 1021),
  'fictional-high', 'renaming an Organization keeps its address name'
);
select is(
  (select address_name from league where id = 1031),
  'league-1-2027-03-06', 'changing a League''s name and date keeps its address name'
);

---------------------------------------------------------------------------
-- No row is without one: not these, and not the seeded ones.
---------------------------------------------------------------------------

select is_empty(
  $$ select address_name from (
       select address_name from association
       union all select address_name from organization
       union all select address_name from league
     ) every
     where address_name is null or address_name !~ '^[a-z0-9]+(-[a-z0-9]+)*$' $$,
  'every Association, Organization and League has a well-formed address name'
);

---------------------------------------------------------------------------
-- An Admin in the browser.
---------------------------------------------------------------------------

insert into organization_member (organization_id, user_id, is_admin) values
  (1021, '00000000-0000-0000-0000-00000001010a', true),
  (1023, '00000000-0000-0000-0000-00000001010b', true),
  (1022, '00000000-0000-0000-0000-00000001010c', true),
  (1021, '00000000-0000-0000-0000-00000001010f', false);
insert into league_team_member (league_id, user_id, role) values
  (1031, '00000000-0000-0000-0000-00000001010f', 'official');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001010a", "role": "authenticated", "email": "admin@address.test"}';

select results_eq(
  $$ insert into league (name, league_date, season, association_id, organization_id, address_name)
     values ('League 2', '2027-03-13', 2027, 1011, 1021, 'my-own-choice')
     returning address_name $$,
  $$ values ('league-2-2027-03-13') $$,
  'an Admin who sends an address name with a new League gets the database''s'
);
select throws_ok(
  $$ update league set address_name = 'my-own-choice' where id = 1031 $$,
  'P0001', 'A league''s address name can only be changed by change_address',
  'an Admin can''t change a League''s address name'
);
select lives_ok(
  $$ update league set name = 'Grand Final' where id = 1031 $$,
  'an Admin still renames a League'
);
select throws_ok(
  $$ update organization set address_name = 'my-own-choice' where id = 1021 $$,
  '42501', null, 'an Admin can''t change an Organization''s address name'
);
select throws_ok(
  $$ insert into organization (association_id, name, address_name) values (1011, 'Sneaky', 'my-own-choice') $$,
  '42501', null, 'an Admin can''t add an Organization with an address name'
);
select throws_ok(
  $$ update association set address_name = 'my-own-choice' where id = 1011 $$,
  '42501', null, 'an Admin can''t change an Association''s address name'
);
select throws_ok(
  $$ insert into association (name, sport, address_name) values ('Sneaky', 'biathlon', 'my-own-choice') $$,
  '42501', null, 'an Admin can''t add an Association with an address name'
);

select lives_ok(
  $$ select public.create_association('Address Test North', 'biathlon', true) $$,
  'signing up with a name that is taken works'
);
select results_eq(
  $$ select a.address_name, o.address_name
     from association a join organization o on o.association_id = a.id
     where a.name = 'Address Test North' $$,
  $$ values ('address-test-north-3', 'address-test-north') $$,
  'and gives the new Association and its Organization an address name'
);

---------------------------------------------------------------------------
-- An Admin of another Organization, an Official, an Admin of another
-- Association, and someone who is signed out.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001010c", "role": "authenticated", "email": "second-organization@address.test"}';

select is_empty(
  $$ update league set address_name = 'hijacked' where id = 1031 returning 1 $$,
  'an Admin of another Organization can''t change a League''s address name'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001010f", "role": "authenticated", "email": "official@address.test"}';

select is_empty(
  $$ update league set address_name = 'hijacked' where id = 1031 returning 1 $$,
  'an Official can''t change their League''s address name'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000001010b", "role": "authenticated", "email": "other-admin@address.test"}';

select is_empty(
  $$ update league set address_name = 'hijacked' where id = 1031 returning 1 $$,
  'an Admin of another Association can''t change a League''s address name'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id, organization_id)
     values ('League 1', '2027-03-06', 2027, 1011, 1021) $$,
  '42501', null, 'or learn which are taken by creating a League there'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select throws_ok($$ update league set address_name = 'hijacked' $$, '42501', null, 'anon: can''t change a League''s');
select throws_ok($$ update organization set address_name = 'hijacked' $$, '42501', null, 'anon: can''t change an Organization''s');
select throws_ok($$ update association set address_name = 'hijacked' $$, '42501', null, 'anon: can''t change an Association''s');

select * from finish();
rollback;
