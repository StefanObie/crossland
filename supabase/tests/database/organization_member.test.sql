-- Members belong to an Organization (#95).
--
-- Association A has two Organizations, Fictional High and Imaginary Club.
-- "both" is a Member of both and Admin of Fictional High only. "high" is a
-- Member of Fictional High only, and "club" the Admin of Imaginary Club.
-- "association-admin" is Association Admin and a Member of neither.
-- Association B has one Organization, with its own Admin. One more user
-- belongs to nothing.

begin;
create extension if not exists pgtap with schema extensions;

select plan(56);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000095001', 'high-admin@organization.test'),
  ('00000000-0000-0000-0000-000000095002', 'both@organization.test'),
  ('00000000-0000-0000-0000-000000095003', 'high@organization.test'),
  ('00000000-0000-0000-0000-000000095004', 'club@organization.test'),
  ('00000000-0000-0000-0000-000000095005', 'admin-b@organization.test'),
  ('00000000-0000-0000-0000-000000095006', 'nobody@organization.test'),
  ('00000000-0000-0000-0000-000000095007', 'association-admin@organization.test');

insert into association (id, name, sport) overriding system value values
  (951, 'Association A', 'biathlon'),
  (952, 'Association B', 'biathlon');
insert into association_admin (association_id, user_id) values
  (951, '00000000-0000-0000-0000-000000095007');

-- Swapped for ones with known ids.
delete from organization where association_id in (951, 952);
insert into organization (id, association_id, name) overriding system value values
  (9511, 951, 'Fictional High'),
  (9512, 951, 'Imaginary Club'),
  (9521, 952, 'Association B');

select lives_ok(
  $$ insert into organization_member (organization_id, user_id, is_admin) values
       (9511, '00000000-0000-0000-0000-000000095001', true),
       (9511, '00000000-0000-0000-0000-000000095002', true),
       (9512, '00000000-0000-0000-0000-000000095002', false),
       (9511, '00000000-0000-0000-0000-000000095003', false),
       (9512, '00000000-0000-0000-0000-000000095004', true),
       (9521, '00000000-0000-0000-0000-000000095005', true) $$,
  'someone can be a Member of two Organizations in one Association, and Admin of only one'
);

insert into league (id, association_id, organization_id, name, league_date, season) overriding system value values
  (9511, 951, 9511, 'High League', '2026-10-01', 2026),
  (9512, 951, 9512, 'Club League', '2026-10-08', 2026);

---------------------------------------------------------------------------
-- Only a Member of the hosting Organization can be on a League's team.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095007", "role": "authenticated", "email": "association-admin@organization.test"}';

select lives_ok(
  $$ insert into league_team_member (league_id, user_id, role) values
       (9511, '00000000-0000-0000-0000-000000095002', 'timekeeper'),
       (9512, '00000000-0000-0000-0000-000000095002', 'placer'),
       (9511, '00000000-0000-0000-0000-000000095003', 'caller') $$,
  'Members of the hosting Organization can be on its League''s team'
);
select throws_ok(
  $$ insert into league_team_member (league_id, user_id, role) values
       (9512, '00000000-0000-0000-0000-000000095003', 'placer') $$,
  '23503', 'Only a Member of the organization that hosts the league can be on its team',
  'a Member of another Organization in the Association can''t be on it'
);
select throws_ok(
  $$ insert into league_team_member (league_id, user_id, role) values
       (9511, '00000000-0000-0000-0000-000000095005', 'placer') $$,
  '23503', null, 'nor can a Member of another Association'
);

---------------------------------------------------------------------------
-- A Member of one of its Organizations is a Member of the Association, and
-- an Admin of one is its Admin.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095001", "role": "authenticated", "email": "high-admin@organization.test"}';

select ok(private.is_association_member(951, as_admin => true), 'an Admin of one Organization is Admin of the Association');
select results_eq(
  $$ select name from league order by name $$,
  $$ values ('High League') $$,
  'but reads the Leagues of their own Organization only'
);
select results_eq(
  $$ select organization_id, count(*)::int from organization_member group by 1 order by 1 $$,
  $$ values (9511, 3) $$,
  'and its memberships only'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095003", "role": "authenticated", "email": "high@organization.test"}';

select ok(private.is_association_member(951), 'a Member of one Organization is a Member of the Association');
select ok(not private.is_association_member(951, as_admin => true), 'but not its Admin');
select ok(not private.is_association_member(952), 'nor a Member of another Association');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095002", "role": "authenticated", "email": "both@organization.test"}';
select ok(
  private.is_association_member(951, as_admin => true),
  'an Admin of one Organization and ordinary Member of another is Admin of the Association'
);

-- "high-admin" joins Association B as an ordinary Member, for these three checks.
reset role;
insert into organization_member (organization_id, user_id) values
  (9521, '00000000-0000-0000-0000-000000095001');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095001", "role": "authenticated", "email": "high-admin@organization.test"}';
select ok(private.is_association_member(952), 'an Admin in one Association can be an ordinary Member of another');
select ok(not private.is_association_member(952, as_admin => true), 'and isn''t its Admin');
select ok(private.is_association_member(951, as_admin => true), 'while still Admin of the first');
reset role;
delete from organization_member
where organization_id = 9521 and user_id = '00000000-0000-0000-0000-000000095001';
set local role authenticated;

---------------------------------------------------------------------------
-- Which Organizations someone belongs to, and is Admin of. associationsOf in
-- lib/associations/memberships.ts is tested with the same cases.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095003", "role": "authenticated", "email": "high@organization.test"}';
select ok(private.is_organization_member(9511), 'a Member of one Organization belongs to that one');
select ok(not private.is_organization_member(9512), 'and not to another in the Association');
select ok(not private.is_organization_member(9511, as_admin => true), 'and isn''t its Admin');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095002", "role": "authenticated", "email": "both@organization.test"}';
select ok(private.is_organization_member(9511, as_admin => true), 'an Admin of one Organization and Member of another is Admin of the first');
select ok(
  private.is_organization_member(9512) and not private.is_organization_member(9512, as_admin => true),
  'and only a Member of the other'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095007", "role": "authenticated", "email": "association-admin@organization.test"}';
select ok(
  private.is_organization_member(9511, as_admin => true) and private.is_organization_member(9512, as_admin => true),
  'an Association Admin is Admin of every Organization without being a Member'
);
select ok(not private.is_organization_member(9521), 'and gets nothing in another Association');

-- The Association Admin joins as an ordinary Member, for this check.
reset role;
insert into organization_member (organization_id, user_id) values
  (9511, '00000000-0000-0000-0000-000000095007');
set local role authenticated;
select ok(
  private.is_organization_member(9511, as_admin => true),
  'an Association Admin who is an ordinary Member is still Admin'
);
reset role;
delete from organization_member where user_id = '00000000-0000-0000-0000-000000095007';
set local role authenticated;

---------------------------------------------------------------------------
-- Listing Members works on one Organization, for Admins only.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095003", "role": "authenticated", "email": "high@organization.test"}';
select is_empty(
  $$ select 1 from organization_members(9511) $$,
  'an ordinary Member can''t list an Organization''s Members'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095005", "role": "authenticated", "email": "admin-b@organization.test"}';
select is_empty(
  $$ select 1 from organization_members(9511) $$,
  'nor can another Association''s Admin'
);
select is_empty(
  $$ select 1 from organization_member where organization_id <> 9521 $$,
  'who can''t read its memberships either'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095002", "role": "authenticated", "email": "both@organization.test"}';
select results_eq(
  $$ select email, is_admin from organization_members(9511) $$,
  $$ values
       ('both@organization.test', true),
       ('high-admin@organization.test', true),
       ('high@organization.test', false) $$,
  'an Admin lists the Members of their Organization, each with the Admin flag held there'
);
select is_empty(
  $$ select 1 from organization_members(9512) $$,
  'but not of another, where they are an ordinary Member'
);

---------------------------------------------------------------------------
-- Who is refused when managing Members.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095003", "role": "authenticated", "email": "high@organization.test"}';
select throws_ok(
  $$ select public.set_member_admin(9511, '00000000-0000-0000-0000-000000095003', true) $$,
  '42501', 'Only an Admin can manage Members', 'an ordinary Member can''t make themselves an Admin'
);
select throws_ok(
  $$ select public.remove_member(9511, '00000000-0000-0000-0000-000000095002') $$,
  '42501', 'Only an Admin can manage Members', 'nor remove anyone'
);
select throws_ok(
  $$ insert into organization_member (organization_id, user_id) values (9512, '00000000-0000-0000-0000-000000095003') $$,
  '42501', null, 'nor add themselves to another Organization directly'
);
select throws_ok(
  $$ update organization_member set is_admin = true $$,
  '42501', null, 'nor change a membership directly'
);
select throws_ok(
  $$ delete from organization_member $$,
  '42501', null, 'nor delete one directly'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095005", "role": "authenticated", "email": "admin-b@organization.test"}';
select throws_ok(
  $$ select public.set_member_admin(9511, '00000000-0000-0000-0000-000000095003', true) $$,
  '42501', 'Only an Admin can manage Members', 'another Association''s Admin can''t make anyone an Admin'
);
select throws_ok(
  $$ select public.remove_member(9511, '00000000-0000-0000-0000-000000095003') $$,
  '42501', 'Only an Admin can manage Members', 'nor remove anyone'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095006", "role": "authenticated", "email": "nobody@organization.test"}';
select is_empty($$ select 1 from organization_member $$, 'without a membership: no memberships');
select throws_ok(
  $$ select public.remove_member(9511, '00000000-0000-0000-0000-000000095003') $$,
  '42501', 'Only an Admin can manage Members', 'and no removing anyone'
);

reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok($$ select 1 from organization_member $$, '42501', null, 'signed out: no memberships');
select throws_ok($$ select 1 from organization_members(9511) $$, '42501', null, 'signed out: no list of Members');
select throws_ok(
  $$ select public.set_member_admin(9511, '00000000-0000-0000-0000-000000095003', true) $$,
  '42501', null, 'signed out: no making an Admin'
);
select throws_ok(
  $$ select public.remove_member(9511, '00000000-0000-0000-0000-000000095003') $$,
  '42501', null, 'signed out: no removing a Member'
);

---------------------------------------------------------------------------
-- Each Organization keeps its own last Admin.
---------------------------------------------------------------------------

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000095007", "role": "authenticated", "email": "association-admin@organization.test"}';

select throws_ok(
  $$ select public.set_member_admin(9512, '00000000-0000-0000-0000-000000095004', false) $$,
  '23514', 'An organization must keep at least one Admin',
  'the last Admin of an Organization can''t be demoted, though another in the Association has Admins'
);
select throws_ok(
  $$ select public.remove_member(9512, '00000000-0000-0000-0000-000000095004') $$,
  '23514', 'An organization must keep at least one Admin',
  'nor removed'
);

---------------------------------------------------------------------------
-- Admin of one Organization only, and named in the audit log.
---------------------------------------------------------------------------

select throws_ok(
  $$ select public.set_member_admin(9512, '00000000-0000-0000-0000-000000095003', true) $$,
  'P0002', 'No such Member',
  'a Member of another Organization can''t be made Admin of this one'
);
select lives_ok(
  $$ select public.set_member_admin(9511, '00000000-0000-0000-0000-000000095002', false) $$,
  'an Admin of one of two Organizations is demoted there'
);
select lives_ok(
  $$ select public.set_member_admin(9512, '00000000-0000-0000-0000-000000095002', true) $$,
  'and made Admin of the other'
);
select results_eq(
  $$ select organization_id, is_admin from organization_member
      where user_id = '00000000-0000-0000-0000-000000095002' order by 1 $$,
  $$ values (9511, false), (9512, true) $$,
  'each change only reaches the Organization it names'
);

---------------------------------------------------------------------------
-- Removing someone from one Organization leaves the other alone.
---------------------------------------------------------------------------

insert into default_team_member (organization_id, user_id, role) values
  (9511, '00000000-0000-0000-0000-000000095002', 'placer'),
  (9512, '00000000-0000-0000-0000-000000095002', 'placer'),
  (9511, '00000000-0000-0000-0000-000000095003', 'caller');

select lives_ok(
  $$ select public.remove_member(9511, '00000000-0000-0000-0000-000000095002') $$,
  'someone in two Organizations is removed from one'
);
select results_eq(
  $$ select organization_id from organization_member where user_id = '00000000-0000-0000-0000-000000095002' $$,
  $$ values (9512) $$,
  'they are still a Member of the other'
);
select results_eq(
  $$ select league_id, role::text from league_team_member
      where user_id = '00000000-0000-0000-0000-000000095002' and ended_at is null $$,
  $$ values (9512, 'placer') $$,
  'and only on the teams of the other''s Leagues'
);
select results_eq(
  $$ select organization_id, user_id::text from default_team_member order by 1, 2 $$,
  $$ values
       (9511, '00000000-0000-0000-0000-000000095003'),
       (9512, '00000000-0000-0000-0000-000000095002') $$,
  'and only on the other''s Default team'
);
select results_eq(
  $$ select action, association_id, organization_id from audit_log where entity = 'member' order by action, organization_id $$,
  $$ values
       ('member.demoted', 951, 9511),
       ('member.made-admin', 951, 9512),
       ('member.removed', 951, 9511) $$,
  'every audit entry about a Member names the Organization'
);

-- "high" is on Fictional High's Default team, not Imaginary Club's.
insert into league (id, association_id, organization_id, name, league_date, season) overriding system value values
  (9513, 951, 9512, 'Club League 2', '2026-11-01', 2026);
select results_eq(
  $$ select user_id::text from league_team_member where league_id = 9513 $$,
  $$ values ('00000000-0000-0000-0000-000000095002') $$,
  'a new League copies the Default team of its own Organization'
);

select lives_ok(
  $$ select public.remove_member(9511, '00000000-0000-0000-0000-000000095003') $$,
  'someone in one Organization is removed from it'
);
select is_empty(
  $$ select 1 from default_team_member where user_id = '00000000-0000-0000-0000-000000095003' $$,
  'they leave the Default team too'
);

---------------------------------------------------------------------------
-- An audit entry can't name an Organization of another Association.
---------------------------------------------------------------------------

reset role;
select throws_ok(
  $$ insert into audit_log (association_id, organization_id, actor, entity, action) values (952, 9511, 'x', 'member', 'x') $$,
  '23503', null, 'an audit entry''s Organization belongs to its Association'
);
select throws_ok(
  $$ insert into audit_log (league_id, organization_id, actor, entity, action) values (9511, 9521, 'x', 'member', 'x') $$,
  '23514', null, 'and an entry about a League names no Organization'
);

select * from finish();
rollback;
