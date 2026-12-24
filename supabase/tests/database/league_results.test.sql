-- League Visibility, the Results slug and anonymous results (#28).
--
-- Association A (Admin, Official) runs Leagues 951-956 with heats 1 (Closed)
-- and 2 (open, or reopened). Association B has one Admin. League 956 is the
-- age bonus League, with a hand-typed season that doesn't match its table.

begin;
create extension if not exists pgtap with schema extensions;

select plan(56);

-- Fixtures, written as the table owner so RLS doesn't apply.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@results.test'),
  ('00000000-0000-0000-0000-0000000000f1', 'official@results.test'),
  ('00000000-0000-0000-0000-00000000000b', 'other-admin@results.test');

insert into association (id, name, sport) overriding system value values
  (951, 'Association A', 'biathlon'),
  (952, 'Association B', 'biathlon');

-- The Organization's name is shown, so it can't be the Association's here.
update organization set name = 'Crossland GNB' where association_id = 951;

insert into organization_member (organization_id, user_id, is_admin)
select o.id, m.user_id::uuid, m.is_admin
from (values
  (951, '00000000-0000-0000-0000-00000000000a', true),
  (951, '00000000-0000-0000-0000-0000000000f1', false),
  (952, '00000000-0000-0000-0000-00000000000b', true)
) as m (association_id, user_id, is_admin)
join organization o using (association_id);

-- A League inserted without a slug gets the default Public one.
insert into league (id, name, league_date, season, association_id) overriding system value values
  (951, 'League 1', '2027-01-10', 2027, 951);
insert into league (id, name, league_date, season, association_id) overriding system value values
  (952, 'League 1', '2027-01-17', 2027, 951);

select is(
  (select results_slug from league where id = 951),
  'crossland-gnb-league-1',
  'a new League defaults to Public with the Organization and League names as its slug'
);
select is(
  (select results_slug from league where id = 952),
  'crossland-gnb-league-1-2',
  'a colliding default slug gets a counter'
);

insert into league (id, name, league_date, season, association_id, visibility, results_slug, pool_length_m)
overriding system value values
  (953, 'Protected One', '2027-02-01', 2027, 951, 'protected', 'Abcdefghijklmnopqrstuv_-XYZ', 50),
  (954, 'Private One', '2027-02-08', 2027, 951, 'private', null, 25),
  (955, 'Association B League', '2027-02-15', 2027, 952, 'public', 'association-b-league', 25),
  (956, 'Bonus League', '2026-09-01', 1999, 951, 'public', 'bonus-league', 50);

insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
  (951, 1, 'Closed', 'Athlete', 'M'),
  (951, 2, 'Open', 'Athlete', 'F'),
  (951, 3, 'No', 'Show', 'M'),
  (951, 4, 'Disqualified', 'Swimmer', 'F');

-- Birth years stay on the athlete; the 2027 table has M40 at 5 and SEN at 3
-- points a year, and U13 at 0.
insert into athlete (association_id, athlete_no, first_name, last_name, gender, birth_year) values
  (951, 11, 'Master', 'Example', 'M', 1981),
  (951, 12, 'Master Band', 'Bottom', 'M', 1987),
  (951, 13, 'Master Too', 'Young', 'M', 1995),
  (951, 14, 'Master No', 'Age', 'M', null),
  (951, 15, 'Senior', 'Example', 'M', 1989),
  (951, 16, 'Junior With', 'Age', 'M', 1960),
  (951, 17, 'Unclassified', 'Age', 'M', 1950);

insert into points_table (
  effective_from, gender, age_category_code, age_category_label, sort_order, age_from, age_to,
  run_distance_m, run_base_time, run_points_per_second,
  swim_distance_m, swim_base_time, swim_points_per_second, bonus_points_per_year,
  short_course_seconds_per_turn, season_year
) values ('1900-01-01', 'M', 'TST', 'Test', 1, 0, 99, 1000, '05:00.00', 1, 100, '01:00.00', 1, 0, 0.8, 1900)
on conflict do nothing;

-- A later season's table must not rescore a League that came before it.
insert into points_table (
  effective_from, gender, age_category_code, age_category_label, sort_order, age_from, age_to,
  run_distance_m, run_base_time, run_points_per_second,
  swim_distance_m, swim_base_time, swim_points_per_second, bonus_points_per_year,
  short_course_seconds_per_turn, season_year
) values ('2028-01-01', 'M', 'TST', 'Test 2028', 1, 0, 99, 1000, '05:00.00', 1, 100, '01:00.00', 1, 0, 0.8, 2028);

insert into entry (league_id, athlete_no, run_heat, swim_heat, swim_lane, age_category_code) values
  (951, 1, 1, 1, 1, 'U13'),
  (951, 2, 2, 1, 2, 'U13'),
  (953, 1, 1, 1, 1, 'U13'),
  (951, 3, 1, 2, 1, 'U13'),
  (951, 4, 2, 2, 2, 'U13'),
  (956, 11, 1, 1, 1, 'M40'),
  (956, 12, 1, 1, 2, 'M40'),
  (956, 13, 1, 1, 3, 'M40'),
  (956, 14, 1, 1, 4, 'M40'),
  (956, 15, 1, 1, 5, 'SEN'),
  (956, 16, 1, 1, 6, 'U13'),
  (956, 17, 1, 1, 7, 'NOPE');

insert into league_race (league_id, run_heat, started_at, device_id, closed_at, closed_by) values
  (951, 1, now(), 'dev', now(), 'official'),
  (951, 2, now(), 'dev', null, null),
  (953, 1, now(), 'dev', now(), 'official'),
  (954, 1, now(), 'dev', now(), 'official'),
  (956, 1, now(), 'dev', now(), 'official');

insert into run_result (league_id, athlete_no, run_heat, run_time, source) values
  (951, 1, 1, '03:00.00', 'reconcile'),
  (951, 2, 2, '03:12.34', 'reconcile'),
  (956, 11, 1, '03:00.00', 'reconcile'),
  (956, 12, 1, '03:00.00', 'reconcile'),
  (956, 13, 1, '03:00.00', 'reconcile'),
  (956, 14, 1, '03:00.00', 'reconcile'),
  (956, 15, 1, '03:00.00', 'reconcile'),
  (956, 16, 1, '03:00.00', 'reconcile'),
  (956, 17, 1, '03:00.00', 'reconcile');
insert into swim_result (league_id, athlete_no, event_no, heat, lane, swim_time, status, source) values
  (951, 2, 1, 1, 2, '00:40.00', 'ok', 'import'),
  (951, 3, 1, 2, 1, null, 'dns', 'import'),
  (951, 4, 1, 2, 2, '00:39.00', 'dq', 'import'),
  (956, 11, 1, 1, 1, '01:20.00', 'ok', 'import');

insert into time_capture (id, league_id, run_heat, seq, elapsed_time, device_id, captured_at) values
  ('tc-open', 951, 2, 1, '05:00.00', 'dev', now());
insert into operator_note (id, league_id, run_heat, anchor, screen, body, device_id, created_at) values
  ('on-open', 951, 1, 0, 'timer', 'secret note', 'dev', now());
insert into audit_log (league_id, actor, entity, action) values
  (951, 'someone', 'league_race', 'close');

---------------------------------------------------------------------------
-- The database refuses a bad slug, whichever path writes it.
---------------------------------------------------------------------------

select throws_ok(
  $$ update league set results_slug = 'crossland-gnb-league-1' where id = 955 $$,
  '23505', null,
  'a duplicate slug is rejected by the unique constraint'
);
select throws_ok(
  $$ update league set results_slug = 'Not Valid' where id = 955 $$,
  '23514', null,
  'a malformed custom slug is rejected'
);
select throws_ok(
  $$ update league set results_slug = 'ab' where id = 955 $$,
  '23514', null,
  'a custom slug under 3 characters is rejected'
);
select throws_ok(
  $$ update league set results_slug = '-leading' where id = 955 $$,
  '23514', null,
  'a custom slug with a leading hyphen is rejected'
);
select throws_ok(
  $$ update league set results_slug = 'double--hyphen' where id = 955 $$,
  '23514', null,
  'a custom slug with a double hyphen is rejected'
);
select throws_ok(
  $$ update league set results_slug = repeat('a', 81) where id = 955 $$,
  '23514', null,
  'a custom slug over 80 characters is rejected'
);
select throws_ok(
  $$ update league set results_slug = 'somewhere' where id = 954 $$,
  '23514', null,
  'a Private League with a slug is rejected'
);
select throws_ok(
  $$ update league set results_slug = null where id = 955 $$,
  '23514', null,
  'a Public League without a slug is rejected'
);
select throws_ok(
  $$ update league set visibility = 'protected', results_slug = 'lowercaseonlylowercaseonly' where id = 955 $$,
  '23514', null,
  'a random slug without an uppercase letter is rejected, so it can never be a custom slug'
);
select throws_ok(
  $$ update league set visibility = 'protected', results_slug = 'Short1' where id = 955 $$,
  '23514', null,
  'a random slug under 22 characters is rejected'
);

---------------------------------------------------------------------------
-- Anonymous readers.
---------------------------------------------------------------------------

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select results_eq(
  $$ select l ->> 'name', l ->> 'heats_total', l ->> 'heats_closed'
     from (select public.league_results('crossland-gnb-league-1') as l) s $$,
  $$ values ('League 1', '2', '1') $$,
  'Public: readable by slug, with how many run heats are Closed'
);
select is(
  (select public.league_results('crossland-gnb-league-1') ->> 'organization_name'),
  'Crossland GNB',
  'Public: names the hosting Organization'
);
select is(
  (select public.league_results('Abcdefghijklmnopqrstuv_-XYZ') ->> 'organization_name'),
  'Crossland GNB',
  'Protected: names the hosting Organization'
);
select results_eq(
  $$ select a ->> 'full_name', a ->> 'run_time', a ->> 'swim_time'
     from jsonb_array_elements(public.league_results('crossland-gnb-league-1') -> 'athletes') a
     order by a ->> 'full_name' $$,
  $$ values ('Closed Athlete', '03:00.00', null),
            ('Open Athlete', null, '00:40.00') $$,
  'Public: a run time shows once its heat is Closed, a swim time whenever it is ok; no-shows and non-ok swims are left out'
);
select is(
  (select public.league_results('crossland-gnb-league-1')::text like '%03:12.34%'),
  false,
  'Public: a run time from a heat that is not Closed is not shown'
);
select is(
  (select public.league_results('crossland-gnb-league-1')::text like '%athlete_no%'),
  false,
  'Public: athlete numbers are never returned'
);
select results_eq(
  $$ select count(*)::int, min(p ->> 'run_base_time'), max((p ->> 'swim_points_per_second')::numeric)::text
     from jsonb_array_elements(public.league_results('crossland-gnb-league-1') -> 'points_table') p $$,
  $$ values (30, '01:30.00', '10') $$,
  'Public: the 2027 points table applies to a League in 2027, not the older test row'
);
select is(
  (select p ->> 'swim_points_per_second'
   from jsonb_array_elements(public.league_results('crossland-gnb-league-1') -> 'points_table') p
   where p ->> 'gender' = 'F' and p ->> 'age_category_code' = 'U13'),
  '10',
  'Public: U/13 swims score 10 points a second'
);
select is(
  (select public.league_results('crossland-gnb-league-1') ->> 'league_id')::integer,
  951,
  'the results name their League, for refreshing its cached page'
);
select is(
  (select public.league_results('crossland-gnb-league-1') ->> 'pool_length_m'),
  '25',
  'Public: a League swims in a 25 m pool unless told otherwise (#70)'
);
select is(
  (select public.league_results('Abcdefghijklmnopqrstuv_-XYZ') ->> 'pool_length_m'),
  '50',
  'Protected: returns the League''s own Pool length'
);
select is(
  (select p ->> 'swim_distance_m'
   from jsonb_array_elements(public.league_results('crossland-gnb-league-1') -> 'points_table') p
   where p ->> 'gender' = 'F' and p ->> 'age_category_code' = 'U13'),
  '50',
  'Public: returns the swim distance, which decides the turns'
);
select is(
  (select p ->> 'short_course_seconds_per_turn'
   from jsonb_array_elements(public.league_results('crossland-gnb-league-1') -> 'points_table') p
   where p ->> 'gender' = 'F' and p ->> 'age_category_code' = 'U13'),
  '0.8',
  'Public: the 2027 season adds 0.8 s per extra turn in a 25 m pool'
);

-- The age bonus: max(0, (season_year - birth_year - age_from) * rate).
select is(
  (select col_description('public.athlete'::regclass, attnum) ilike '%estimated%'
   from pg_attribute
   where attrelid = 'public.athlete'::regclass and attname = 'birth_year'),
  true,
  'athlete.birth_year is described in the schema as estimated'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.league_results('bonus-league') -> 'athletes')),
  7,
  'Bonus: every athlete with a time is returned'
);
select is(
  (select a ->> 'bonus_points' from jsonb_array_elements(public.league_results('bonus-league') -> 'athletes') a
   where a ->> 'full_name' = 'Master Example'),
  '30',
  'Bonus: (2027 - 1981 - 40) * 5, from season_year and not the League''s hand-typed season'
);
select is(
  (select a ->> 'bonus_points' from jsonb_array_elements(public.league_results('bonus-league') -> 'athletes') a
   where a ->> 'full_name' = 'Master Band Bottom'),
  '0',
  'Bonus: the bottom of the age band gives 0'
);
select is(
  (select a ->> 'bonus_points' from jsonb_array_elements(public.league_results('bonus-league') -> 'athletes') a
   where a ->> 'full_name' = 'Master Too Young'),
  '0',
  'Bonus: an athlete younger than their entry''s age band floors at 0'
);
select is(
  (select a ->> 'bonus_points' from jsonb_array_elements(public.league_results('bonus-league') -> 'athletes') a
   where a ->> 'full_name' = 'Master No Age'),
  '0',
  'Bonus: a missing birth year gives 0'
);
select is(
  (select a ->> 'bonus_points' from jsonb_array_elements(public.league_results('bonus-league') -> 'athletes') a
   where a ->> 'full_name' = 'Senior Example'),
  '30',
  'Bonus: uses the age_from and rate of the age category on the entry, (2027 - 1989 - 28) * 3'
);
select is(
  (select a ->> 'bonus_points' from jsonb_array_elements(public.league_results('bonus-league') -> 'athletes') a
   where a ->> 'full_name' = 'Junior With Age'),
  '0',
  'Bonus: the entry''s age category decides the rate, however old the athlete is'
);
select is(
  (select a ->> 'bonus_points' from jsonb_array_elements(public.league_results('bonus-league') -> 'athletes') a
   where a ->> 'full_name' = 'Unclassified Age'),
  null,
  'Bonus: an Unclassified athlete has none'
);
select is(
  (select public.league_results('bonus-league')::text like '%birth_year%'),
  false,
  'Bonus: the anonymous response never has the key birth_year'
);
select is(
  (select public.league_results('bonus-league')::text like '%1981%'),
  false,
  'Bonus: the anonymous response never has a birth year value'
);
select throws_ok(
  $$ select private.age_bonus_points(2027, 1981, 40, 5) $$,
  '42501', null,
  'anon: can''t call the bonus function directly'
);

select is(
  (select public.league_results('Abcdefghijklmnopqrstuv_-XYZ') ->> 'visibility'),
  'protected',
  'Protected: readable by its random slug'
);
select is(
  (select public.league_results('Abcdefghijklmnopqrstuv_-xyz')),
  null,
  'Protected: a different slug returns nothing'
);
select is(
  (select public.league_results('private-one')),
  null,
  'Private: nothing is readable'
);
select is(
  (select public.league_results('no-such-league')),
  null,
  'an unknown slug returns nothing, just like a Private League'
);
select is((select public.league_results(null)), null, 'a null slug returns nothing');

select throws_ok($$ select 1 from league $$, '42501', null, 'anon: still no leagues');
select throws_ok($$ select 1 from entry $$, '42501', null, 'anon: still no entries');
select throws_ok($$ select 1 from league_race $$, '42501', null, 'anon: still no heats');
select throws_ok($$ select 1 from operator_note $$, '42501', null, 'anon: no operator notes');
select throws_ok($$ select 1 from time_capture $$, '42501', null, 'anon: no captures');
select throws_ok($$ select 1 from audit_log $$, '42501', null, 'anon: no audit log');

---------------------------------------------------------------------------
-- Only an Admin changes Visibility or the slug.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f1", "role": "authenticated", "email": "official@results.test"}';

select is_empty(
  $$ update league set visibility = 'private', results_slug = null where id = 951 returning 1 $$,
  'an Official can''t change Visibility'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated", "email": "other-admin@results.test"}';

select is_empty(
  $$ update league set results_slug = 'hijacked' where id = 951 returning 1 $$,
  'an Admin of another Association can''t change the slug'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated", "email": "admin@results.test"}';

select lives_ok(
  $$ update league set results_slug = 'gnb-league-1' where id = 951 $$,
  'an Admin changes the slug'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  (select public.league_results('crossland-gnb-league-1')),
  null,
  'the old address stops working'
);

-- Protected: changing the slug (regenerating) and going Private, as an Admin.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated", "email": "admin@results.test"}';

select lives_ok(
  $$ update league set results_slug = 'Regeneratedslug0123456789' where id = 953 $$,
  'an Admin regenerates a Protected slug'
);
select lives_ok(
  $$ update league set visibility = 'private', results_slug = null where id = 952 $$,
  'an Admin makes a League Private'
);
select lives_ok(
  $$ update league set visibility = 'public', results_slug = 'back-again' where id = 954 $$,
  'an Admin makes a Private League Public with a slug'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  (select public.league_results('Abcdefghijklmnopqrstuv_-XYZ')),
  null,
  'Protected: a regenerated-away slug returns nothing'
);

select * from finish();
rollback;
