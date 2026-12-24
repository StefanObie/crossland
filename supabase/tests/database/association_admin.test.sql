-- Association Admin and Organization Admin are two Roles (#97).
--
-- Association 981 has an Association Admin who is a Member of none of its
-- Organizations, an Organization Admin who isn't Association Admin, a plain
-- Member, League 981 and athletes 90001 and 90002. Association 982 has an
-- Association Admin of its own. One more user belongs to nothing.

begin;
create extension if not exists pgtap with schema extensions;

select plan(58);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000098101', 'association-admin@roles.test'),
  ('00000000-0000-0000-0000-000000098102', 'organization-admin@roles.test'),
  ('00000000-0000-0000-0000-000000098103', 'member@roles.test'),
  ('00000000-0000-0000-0000-000000098201', 'other-admin@roles.test'),
  ('00000000-0000-0000-0000-000000098301', 'nobody@roles.test');

insert into association (id, name, sport) overriding system value values
  (981, 'Roles Association', 'biathlon'),
  (982, 'Other Roles Association', 'biathlon');

insert into association_admin (association_id, user_id) values
  (981, '00000000-0000-0000-0000-000000098101'),
  (982, '00000000-0000-0000-0000-000000098201');

insert into organization_member (organization_id, user_id, is_admin)
select o.id, m.user_id::uuid, m.is_admin
from (values
  (981, '00000000-0000-0000-0000-000000098102', true),
  (981, '00000000-0000-0000-0000-000000098103', false),
  (982, '00000000-0000-0000-0000-000000098201', true)
) as m (association_id, user_id, is_admin)
join organization o using (association_id);

insert into league (id, name, league_date, season, association_id) overriding system value values
  (981, 'Roles League', '2026-01-01', 2026, 981);

insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
  (981, 90001, 'Ada', 'Fictional', 'F'),
  (981, 90002, 'Bruno', 'Pretend', 'M');

-- The Organization of Association 981, for the calls below.
create temporary view roles_organization as
  select id from public.organization where association_id = 981;
grant select on roles_organization to authenticated, anon;

---------------------------------------------------------------------------
-- An Organization Admin who isn't Association Admin.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000098102", "email": "organization-admin@roles.test", "role": "authenticated"}';

select is_empty(
  $$ update athlete set last_name = 'Renamed' where association_id = 981 returning 1 $$,
  'an Organization Admin can''t change a stored athlete'
);
select is_empty(
  $$ delete from athlete where association_id = 981 returning 1 $$,
  'an Organization Admin can''t delete a stored athlete'
);
select throws_ok(
  $$ select public.save_athlete_ages(981, 2026, '[{"athlete_no": 90001, "birth_year": 2014}]') $$,
  '42501', null, 'an Organization Admin can''t upload ages'
);
select throws_ok(
  $$ insert into swim_folder (association_id, drive_folder_id) values (981, 'folder981') $$,
  '42501', null, 'an Organization Admin can''t set the Swim folder'
);

reset role;
insert into swim_folder (association_id, drive_folder_id) values (981, 'folder981');
set local role authenticated;

select is_empty(
  $$ update swim_folder set drive_folder_id = 'other981' where association_id = 981 returning 1 $$,
  'an Organization Admin can''t change the Swim folder'
);
select is_empty(
  $$ delete from swim_folder where association_id = 981 returning 1 $$,
  'an Organization Admin can''t remove the Swim folder'
);
select results_eq(
  $$ select drive_folder_id from swim_folder where association_id = 981 $$,
  $$ values ('folder981') $$,
  'an Organization Admin still reads the Swim folder, to fetch from it'
);
select lives_ok(
  $$ insert into athlete (association_id, athlete_no, first_name, last_name, gender)
     values (981, 90003, 'Cora', 'Madeup', 'F') $$,
  'an Organization Admin adds an athlete'
);
select lives_ok(
  $$ select public.correct_athlete_age(981, 90001, 12) $$,
  'an Organization Admin corrects an age'
);
select lives_ok(
  $$ insert into league (name, league_date, season, association_id) values ('Org League', '2026-02-01', 2026, 981) $$,
  'an Organization Admin still creates Leagues'
);
select isnt_empty(
  $$ select * from public.organization_members((select id from roles_organization)) $$,
  'an Organization Admin still manages Members'
);

---------------------------------------------------------------------------
-- Making someone Admin on the Members tab makes an Organization Admin only,
-- and nobody gives themselves the Association Admin Role.
---------------------------------------------------------------------------

select lives_ok(
  $$ select public.set_member_admin((select id from roles_organization), '00000000-0000-0000-0000-000000098103', true) $$,
  'an Organization Admin makes a Member an Admin'
);
select is_empty(
  $$ select 1 from association_admin where user_id = '00000000-0000-0000-0000-000000098103' $$,
  'who doesn''t become Association Admin'
);
select lives_ok(
  $$ select public.set_member_admin((select id from roles_organization), '00000000-0000-0000-0000-000000098103', false) $$,
  'and can be demoted again'
);
select results_eq(
  $$ select user_id from association_admin $$,
  $$ values ('00000000-0000-0000-0000-000000098101'::uuid) $$,
  'a Member reads who their Association''s Association Admins are, and no others'
);
select throws_ok(
  $$ insert into association_admin (association_id, user_id) values (981, '00000000-0000-0000-0000-000000098102') $$,
  '42501', null, 'an Organization Admin can''t make themselves Association Admin'
);
select throws_ok(
  $$ update association_admin set user_id = '00000000-0000-0000-0000-000000098102' where association_id = 981 $$,
  '42501', null, 'an Organization Admin can''t take over the Role'
);
select throws_ok(
  $$ delete from association_admin where association_id = 981 $$,
  '42501', null, 'an Organization Admin can''t remove an Association Admin'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000098103", "role": "authenticated"}';
select throws_ok(
  $$ insert into association_admin (association_id, user_id) values (981, '00000000-0000-0000-0000-000000098103') $$,
  '42501', null, 'a Member can''t make themselves Association Admin'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000098301", "role": "authenticated"}';
select is_empty(
  $$ select 1 from association_admin $$,
  'someone with no Association reads no Association Admins'
);
select throws_ok(
  $$ insert into association_admin (association_id, user_id) values (981, '00000000-0000-0000-0000-000000098301') $$,
  '42501', null, 'an outsider can''t make themselves Association Admin'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select 1 from association_admin $$,
  '42501', null, 'signed out, nobody reads Association Admins'
);
select throws_ok(
  $$ insert into association_admin (association_id, user_id) values (981, '00000000-0000-0000-0000-000000098301') $$,
  '42501', null, 'signed out, nobody gives the Role'
);

---------------------------------------------------------------------------
-- An Association Admin of another Association gets none of this.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000098201", "email": "other-admin@roles.test", "role": "authenticated"}';

select is_empty(
  $$ select 1 from league where association_id = 981 $$,
  'another Association''s Admin reads none of its Leagues'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id) values ('Sneaky', '2026-02-01', 2026, 981) $$,
  '42501', null, 'nor creates one'
);
select is_empty(
  $$ update athlete set last_name = 'Renamed' where association_id = 981 returning 1 $$,
  'nor changes its athletes'
);
select throws_ok(
  $$ select public.save_athlete_ages(981, 2026, '[{"athlete_no": 90001, "birth_year": 2014}]') $$,
  '42501', null, 'nor uploads its ages'
);
select is_empty(
  $$ delete from swim_folder where association_id = 981 returning 1 $$,
  'nor removes its Swim folder'
);
select is_empty(
  $$ select * from public.organization_members((select id from roles_organization)) $$,
  'nor lists its Members'
);
select throws_ok(
  $$ insert into default_team_member (organization_id, user_id, role)
     select id, '00000000-0000-0000-0000-000000098103', 'placer' from roles_organization $$,
  '42501', null, 'nor changes its Default team'
);

reset role;
select throws_ok(
  $$ select public.send_invitation((select id from roles_organization), 'sneaky@roles.test', null, null, 'hash-other', '00000000-0000-0000-0000-000000098201') $$,
  '42501', 'Only an Admin can invite Members', 'nor invites to its Organization'
);

---------------------------------------------------------------------------
-- An Association Admin who isn't a Member of the Organization.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000098101", "email": "association-admin@roles.test", "role": "authenticated"}';

select results_eq(
  $$ select name from association $$,
  $$ values ('Roles Association') $$,
  'an Association Admin reads their Association without being a Member'
);
select results_eq(
  $$ insert into league (name, league_date, season, association_id)
     values ('Admin League', '2026-03-01', 2026, 981) returning name $$,
  $$ values ('Admin League') $$,
  'creates a League in it'
);
select isnt_empty(
  $$ update league set name = 'Renamed League' where id = 981 returning 1 $$,
  'changes its Leagues'
);
select lives_ok(
  $$ insert into league_team_member (league_id, user_id, role)
     values (981, '00000000-0000-0000-0000-000000098103', 'placer') $$,
  'manages a League team'
);
select results_eq(
  $$ select email from public.organization_members((select id from roles_organization)) $$,
  $$ values ('member@roles.test'), ('organization-admin@roles.test') $$,
  'lists the Organization''s Members'
);
select lives_ok(
  $$ select public.set_member_admin((select id from roles_organization), '00000000-0000-0000-0000-000000098103', true) $$,
  'makes a Member an Admin'
);
select lives_ok(
  $$ insert into default_team_member (organization_id, user_id, role)
     select id, '00000000-0000-0000-0000-000000098103', 'placer' from roles_organization $$,
  'changes the Default team'
);
select lives_ok(
  $$ select public.remove_member((select id from roles_organization), '00000000-0000-0000-0000-000000098103') $$,
  'removes a Member'
);

reset role;
select lives_ok(
  $$ select public.send_invitation((select id from roles_organization), 'invited@roles.test', null, null, 'hash-roles', '00000000-0000-0000-0000-000000098101') $$,
  'invites to the Organization'
);
set local role authenticated;
select lives_ok(
  $$ select public.cancel_invitation((select id from invitation where email = 'invited@roles.test')) $$,
  'and cancels the Invitation'
);

select isnt_empty(
  $$ update athlete set last_name = 'Imaginary' where association_id = 981 and athlete_no = 90001 returning 1 $$,
  'changes a stored athlete'
);
select isnt_empty(
  $$ delete from athlete where association_id = 981 and athlete_no = 90002 returning 1 $$,
  'deletes a stored athlete'
);
select results_eq(
  $$ select public.save_athlete_ages(981, 2026, '[{"athlete_no": 90001, "birth_year": 2014}]') $$,
  $$ values (1) $$,
  'uploads ages'
);
select isnt_empty(
  $$ update swim_folder set drive_folder_id = 'new981' where association_id = 981 returning 1 $$,
  'changes the Swim folder'
);
select isnt_empty(
  $$ delete from swim_folder where association_id = 981 returning 1 $$,
  'removes the Swim folder'
);
select lives_ok(
  $$ insert into swim_folder (association_id, drive_folder_id) values (981, 'folder981') $$,
  'and sets it'
);

reset role;
insert into organization_member (organization_id, user_id)
select id, '00000000-0000-0000-0000-000000098101' from roles_organization;
set local role authenticated;

select ok(
  private.is_association_member(981, as_admin => true),
  'an Association Admin who is an ordinary Member is still Admin'
);
select ok(
  not private.is_association_member(982),
  'and gets nothing in another Association'
);

reset role;
delete from organization_member
where user_id = '00000000-0000-0000-0000-000000098101';

---------------------------------------------------------------------------
-- An Association always keeps at least one Association Admin.
---------------------------------------------------------------------------

reset role;

select throws_ok(
  $$ delete from association_admin where association_id = 981 $$,
  '23514', 'An association must keep at least one Association Admin',
  'the last Association Admin can''t be removed, not even by the table owner'
);
select throws_ok(
  $$ update association_admin set association_id = 982 where association_id = 981 $$,
  '23514', null, 'nor moved to another Association'
);
select throws_ok(
  $$ update association_admin set user_id = '00000000-0000-0000-0000-000000098102' where association_id = 981 $$,
  '23514', null, 'nor replaced in place'
);
select throws_ok(
  $$ delete from auth.users where id = '00000000-0000-0000-0000-000000098101' $$,
  '23514', null, 'nor lost by deleting their account'
);
select throws_ok(
  $$ truncate association_admin $$,
  '23514', null, 'nor truncated away'
);

insert into association_admin (association_id, user_id) values
  (981, '00000000-0000-0000-0000-000000098102');

select throws_ok(
  $$ delete from association_admin where association_id = 981 $$,
  '23514', null, 'two can''t be removed in one go'
);
select lives_ok(
  $$ delete from association_admin where association_id = 981 and user_id = '00000000-0000-0000-0000-000000098101' $$,
  'with another one left, an Association Admin can be removed'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000098101", "role": "authenticated"}';
select is_empty(
  $$ select 1 from association $$,
  'and then, being no Member, sees nothing of the Association'
);

reset role;

-- League and athlete rows point at the Association without a cascade.
insert into association (id, name, sport) overriding system value values
  (983, 'Short-lived Association', 'biathlon');
insert into association_admin (association_id, user_id) values
  (983, '00000000-0000-0000-0000-000000098301');
select lives_ok(
  $$ delete from association where id = 983 $$,
  'deleting a whole Association takes its Association Admins with it'
);

select * from finish();
rollback;
