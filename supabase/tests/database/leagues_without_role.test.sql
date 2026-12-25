-- What a Member sees of the Leagues they hold no Role on (#99).
--
-- Association 991 has two Organizations: Fictional High (9911) hosts Leagues
-- 9911 (Public), 9912 (Protected) and 9913 (Private), and Imaginary Club
-- (9912) hosts League 9914. "member" belongs to Fictional High and is on no
-- team, and "club-member" is the same in Imaginary Club. "placer" is on League
-- 9911's team, "former" was on it, "high-admin" is Admin of Fictional High, and
-- "association-admin" is a Member of nothing.
-- Association 992 has a Member and a League of its own. "nobody" belongs to
-- nothing.

begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000099101', 'member@no-role.test'),
  ('00000000-0000-0000-0000-000000099102', 'placer@no-role.test'),
  ('00000000-0000-0000-0000-000000099103', 'former@no-role.test'),
  ('00000000-0000-0000-0000-000000099104', 'high-admin@no-role.test'),
  ('00000000-0000-0000-0000-000000099105', 'association-admin@no-role.test'),
  ('00000000-0000-0000-0000-000000099106', 'club-member@no-role.test'),
  ('00000000-0000-0000-0000-000000099201', 'other-member@no-role.test'),
  ('00000000-0000-0000-0000-000000099301', 'nobody@no-role.test');

insert into association (id, name, sport) overriding system value values
  (991, 'No Role Association', 'biathlon'),
  (992, 'Other No Role Association', 'biathlon');

-- Swapped for ones with known ids.
delete from organization where association_id in (991, 992);
insert into organization (id, association_id, name) overriding system value values
  (9911, 991, 'Fictional High'),
  (9912, 991, 'Imaginary Club'),
  (9921, 992, 'Pretend Academy');

insert into association_admin (association_id, user_id) values
  (991, '00000000-0000-0000-0000-000000099105');

insert into organization_member (organization_id, user_id, is_admin) values
  (9911, '00000000-0000-0000-0000-000000099101', false),
  (9911, '00000000-0000-0000-0000-000000099102', false),
  (9911, '00000000-0000-0000-0000-000000099103', false),
  (9911, '00000000-0000-0000-0000-000000099104', true),
  (9912, '00000000-0000-0000-0000-000000099106', false),
  (9921, '00000000-0000-0000-0000-000000099201', false);

insert into league
  (id, association_id, organization_id, name, league_date, season, visibility, results_slug)
overriding system value values
  (9911, 991, 9911, 'Public League', '2026-10-01', 2026, 'public', 'no-role-public'),
  (9912, 991, 9911, 'Protected League', '2026-10-08', 2026, 'protected', 'NoRoleProtectedLink0001'),
  (9913, 991, 9911, 'Private League', '2026-10-15', 2026, 'private', null),
  (9914, 991, 9912, 'Club League', '2026-10-22', 2026, 'public', 'no-role-club'),
  (9921, 992, 9921, 'Academy League', '2026-10-29', 2026, 'public', 'no-role-academy');

insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
  (991, 90001, 'Ada', 'Fictional', 'F');
insert into entry (league_id, athlete_no, run_heat, swim_heat, swim_lane, age_category_code) values
  (9911, 90001, 1, 1, 1, 'U13');
insert into run_result (league_id, athlete_no, run_heat, run_time, source) values
  (9911, 90001, 1, '03:00.00', 'auto');

insert into league_team_member (league_id, user_id, role) values
  (9911, '00000000-0000-0000-0000-000000099102', 'placer'),
  (9911, '00000000-0000-0000-0000-000000099103', 'official');
update league_team_member set ended_at = now()
where user_id = '00000000-0000-0000-0000-000000099103';

---------------------------------------------------------------------------
-- A Member without any Role.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099101", "role": "authenticated"}';

-- select *, so a column added to the function later fails here.
select results_eq(
  $$ select * from leagues_without_role(991) $$,
  $$ values
    ('Public League', '2026-10-01'::date, 'Fictional High'),
    ('Protected League', '2026-10-08'::date, 'Fictional High'),
    ('Private League', '2026-10-15'::date, 'Fictional High'),
    ('Club League', '2026-10-22'::date, 'Imaginary Club')
  $$,
  'a Member without a Role gets the name, date and host of every League, whatever its Visibility, and nothing else'
);
select is_empty($$ select 1 from league $$, 'a Member without a Role still can''t read a League');
select is_empty($$ select 1 from league_team_member $$, 'a Member without a Role still can''t read a team');
select is_empty($$ select 1 from entry $$, 'a Member without a Role still can''t read a Start list');
select is_empty($$ select 1 from run_result $$, 'a Member without a Role still can''t read results');
select is_empty(
  $$ select 1 from leagues_without_role(992) $$,
  'a Member gets nothing of another Association'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099106", "role": "authenticated"}';
select results_eq(
  $$ select name from leagues_without_role(991) $$,
  $$ values ('Public League'), ('Protected League'), ('Private League'), ('Club League') $$,
  'a Member of the other Organization gets the same Leagues'
);

---------------------------------------------------------------------------
-- Members with a Role get only the Leagues it doesn't cover.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099102", "role": "authenticated"}';
select results_eq(
  $$ select name from leagues_without_role(991) $$,
  $$ values ('Protected League'), ('Private League'), ('Club League') $$,
  'a Placer gets every League but the one they are on the team of'
);
select results_eq(
  $$ select name from league $$,
  $$ values ('Public League') $$,
  'a Placer reads that one in full instead'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099103", "role": "authenticated"}';
select results_eq(
  $$ select name from leagues_without_role(991) where name = 'Public League' $$,
  $$ values ('Public League') $$,
  'someone taken off a team gets that League too'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099104", "role": "authenticated"}';
select results_eq(
  $$ select name from leagues_without_role(991) $$,
  $$ values ('Club League') $$,
  'an Organization Admin gets the other Organization''s Leagues'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099105", "role": "authenticated"}';
select is_empty(
  $$ select 1 from leagues_without_role(991) $$,
  'an Association Admin has a Role on every League, so gets none'
);
select is_empty(
  $$ select 1 from leagues_without_role(992) $$,
  'an Association Admin gets nothing of another Association'
);

---------------------------------------------------------------------------
-- Everyone else is refused.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099201", "role": "authenticated"}';
select is_empty(
  $$ select 1 from leagues_without_role(991) $$,
  'a Member of another Association gets nothing'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099301", "role": "authenticated"}';
select is_empty(
  $$ select 1 from leagues_without_role(991) $$,
  'someone who belongs to nothing gets nothing'
);

-- As the API sees a session without a user.
set local request.jwt.claims = '{"role": "authenticated"}';
select is_empty(
  $$ select 1 from leagues_without_role(991) $$,
  'a session without a user gets nothing'
);

reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select 1 from leagues_without_role(991) $$,
  '42501', null, 'someone who is signed out can''t call it'
);

reset role;

select * from finish();
rollback;
