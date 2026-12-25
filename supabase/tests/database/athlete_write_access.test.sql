-- Only an Association Admin changes or removes a stored athlete
-- (#60, #97, ADR 0002). An Official adds athletes, and saves an age through the
-- functions for it.
--
-- Association 991 has an Admin, an Official and a Timekeeper, League 991 and
-- athletes 90001 and 90002. Association 992 has an Admin of its own. Each
-- Admin holds both Roles; association_admin.test.sql has one who holds one.

begin;
create extension if not exists pgtap with schema extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000099101', 'admin@athletes.test'),
  ('00000000-0000-0000-0000-000000099102', 'official@athletes.test'),
  ('00000000-0000-0000-0000-000000099103', 'timekeeper@athletes.test'),
  ('00000000-0000-0000-0000-000000099104', 'other-admin@athletes.test');

insert into association (id, name, sport) overriding system value values
  (991, 'Athletes Association', 'biathlon'),
  (992, 'Other Association', 'biathlon');

insert into association_admin (association_id, user_id) values
  (991, '00000000-0000-0000-0000-000000099101'),
  (992, '00000000-0000-0000-0000-000000099104');

insert into organization_member (organization_id, user_id, is_admin)
select o.id, m.user_id::uuid, m.is_admin
from (values
  (991, '00000000-0000-0000-0000-000000099101', true),
  (991, '00000000-0000-0000-0000-000000099102', false),
  (991, '00000000-0000-0000-0000-000000099103', false),
  (992, '00000000-0000-0000-0000-000000099104', true)
) as m (association_id, user_id, is_admin)
join organization o using (association_id);

insert into league (id, name, league_date, season, association_id) overriding system value values
  (991, 'Athletes League', '2026-01-01', 2026, 991);

insert into league_team_member (league_id, user_id, role) values
  (991, '00000000-0000-0000-0000-000000099102', 'official'),
  (991, '00000000-0000-0000-0000-000000099103', 'timekeeper');

insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
  (991, 90001, 'Ada', 'Fictional', 'F'),
  (991, 90002, 'Bruno', 'Pretend', 'M');

---------------------------------------------------------------------------
-- Signed out, a Timekeeper and another Association's Admin are refused.
---------------------------------------------------------------------------

set local role anon;
select throws_ok(
  $$ update athlete set last_name = 'Renamed' where association_id = 991 $$,
  '42501', null, 'signed out, nobody changes an athlete'
);
select throws_ok(
  $$ delete from athlete where association_id = 991 $$,
  '42501', null, 'signed out, nobody deletes an athlete'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099103", "email": "timekeeper@athletes.test", "role": "authenticated"}';
select is_empty(
  $$ update athlete set last_name = 'Renamed' where association_id = 991 returning 1 $$,
  'a Timekeeper can''t change an athlete'
);
select is_empty(
  $$ delete from athlete where association_id = 991 returning 1 $$,
  'a Timekeeper can''t delete an athlete'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099104", "email": "other-admin@athletes.test", "role": "authenticated"}';
select is_empty(
  $$ update athlete set last_name = 'Renamed' where association_id = 991 returning 1 $$,
  'an Admin of another Association can''t change an athlete'
);
select is_empty(
  $$ delete from athlete where association_id = 991 returning 1 $$,
  'an Admin of another Association can''t delete an athlete'
);

---------------------------------------------------------------------------
-- An Official adds athletes, but never changes or deletes a stored one.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099102", "email": "official@athletes.test", "role": "authenticated"}';
select is_empty(
  $$ update athlete set last_name = 'Renamed' where association_id = 991 returning 1 $$,
  'an Official can''t change an athlete''s name'
);
select is_empty(
  $$ update athlete set gender = 'M' where association_id = 991 returning 1 $$,
  'an Official can''t change an athlete''s gender'
);
select is_empty(
  $$ delete from athlete where association_id = 991 returning 1 $$,
  'an Official can''t delete an athlete'
);
select throws_ok(
  $$
    insert into athlete (association_id, athlete_no, first_name, last_name, gender)
    values (991, 90001, 'Ada', 'Fictionel', 'F')
    on conflict (association_id, athlete_no) do update set last_name = excluded.last_name
  $$,
  '42501', null, 'an Official can''t overwrite an athlete by adding them again'
);

-- As a start list import and a Late entry write.
select lives_ok(
  $$
    insert into athlete (association_id, athlete_no, first_name, last_name, gender)
    values (991, 90001, 'Ada', 'Fictionel', 'M'), (991, 90003, 'Cora', 'Madeup', 'F')
    on conflict (association_id, athlete_no) do nothing
  $$,
  'an Official adds the athletes who aren''t stored yet'
);
select results_eq(
  $$ select athlete_no, full_name, gender::text from athlete where association_id = 991 order by athlete_no $$,
  $$ values (90001, 'Ada Fictional', 'F'), (90002, 'Bruno Pretend', 'M'), (90003, 'Cora Madeup', 'F') $$,
  'adding leaves every stored athlete as they were'
);
select lives_ok(
  $$
    insert into entry (league_id, athlete_no, run_heat, age_category_code)
    values (991, 90001, 1, 'U13'), (991, 90003, 1, 'U13')
  $$,
  'an Official enters a stored and a new athlete'
);

-- The functions that save an age still work.
select results_eq(
  $$ select public.set_late_entry_age(991, 90003, 12) $$,
  $$ values (array[991]) $$,
  'an Official gives a Late entry''s age'
);
select results_eq(
  $$ select public.correct_athlete_age(991, 90001, 12) $$,
  $$ values (array[991]) $$,
  'an Official corrects an age'
);

---------------------------------------------------------------------------
-- An Association Admin does both.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099101", "email": "admin@athletes.test", "role": "authenticated"}';
select results_eq(
  $$ update athlete set last_name = 'Imaginary', gender = 'M' where association_id = 991 and athlete_no = 90001 returning full_name, gender::text $$,
  $$ values ('Ada Imaginary', 'M') $$,
  'an Association Admin changes an athlete'
);
select results_eq(
  $$ delete from athlete where association_id = 991 and athlete_no = 90002 returning athlete_no $$,
  $$ values (90002) $$,
  'an Association Admin deletes an athlete'
);
select throws_ok(
  $$ update athlete set association_id = 992 where association_id = 991 and athlete_no = 90001 $$,
  '42501', null, 'an Admin can''t move an athlete to an Association they don''t run'
);

reset role;

select * from finish();
rollback;
