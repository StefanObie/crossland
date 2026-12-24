-- Saving Late entries together with a heat's Reconciliation (#90): either the
-- Late entries are on the Start list and the heat is Closed, or nothing
-- changed.
--
-- Association A runs Leagues 1 and 3, and its second Organization runs League
-- 2. Association B runs League 4. In League 1, #90101 is on the Start list in
-- heat 1 and #90102 in heat 2. #90103 to #90105 are athletes of Association A
-- who aren't on it, and #90106 is an athlete of Association B.

begin;
create extension if not exists pgtap with schema extensions;

select plan(28);

insert into association (id, name, sport) overriding system value values
  (901, 'Late Save Association', 'biathlon'),
  (902, 'Elsewhere Association', 'biathlon');

insert into organization (id, association_id, name) overriding system value values
  (9012, 901, 'Second Organization');

insert into league (id, name, league_date, season, association_id, organization_id) overriding system value values
  (901, 'League 1', '2027-02-01', 2027, 901,
    (select id from organization where association_id = 901 and id <> 9012)),
  (902, 'League 2', '2027-02-01', 2027, 901, 9012),
  (903, 'League 3', '2027-02-08', 2027, 901,
    (select id from organization where association_id = 901 and id <> 9012)),
  (904, 'League 4', '2027-02-01', 2027, 902,
    (select id from organization where association_id = 902));

insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
  (901, 90101, 'Ada', 'Fictional', 'F'),
  (901, 90102, 'Ben', 'Madeup', 'M'),
  (901, 90103, 'Cleo', 'Pretend', 'F'),
  (901, 90104, 'Dan', 'Imaginary', 'M'),
  (901, 90105, 'Eve', 'Placeholder', 'F'),
  (902, 90106, 'Finn', 'Fictional', 'M');

insert into entry (league_id, athlete_no, run_heat, swim_heat, swim_lane, age_category_code) values
  (901, 90101, 1, 3, 4, 'U13'),
  (901, 90102, 2, null, null, 'U15');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000090101', 'official@late-save.test'),
  ('00000000-0000-0000-0000-000000090102', 'timekeeper@late-save.test'),
  ('00000000-0000-0000-0000-000000090103', 'placer@late-save.test'),
  ('00000000-0000-0000-0000-000000090104', 'caller@late-save.test'),
  ('00000000-0000-0000-0000-000000090105', 'no-team@late-save.test'),
  ('00000000-0000-0000-0000-000000090106', 'admin@late-save.test'),
  ('00000000-0000-0000-0000-000000090107', 'official-league-2@late-save.test'),
  ('00000000-0000-0000-0000-000000090108', 'official-league-3@late-save.test'),
  ('00000000-0000-0000-0000-000000090109', 'official-league-4@late-save.test');

insert into organization_member (organization_id, user_id, is_admin)
select l.organization_id, m.user_id::uuid, m.is_admin
from (values
  (901, '00000000-0000-0000-0000-000000090101', false),
  (901, '00000000-0000-0000-0000-000000090102', false),
  (901, '00000000-0000-0000-0000-000000090103', false),
  (901, '00000000-0000-0000-0000-000000090104', false),
  (901, '00000000-0000-0000-0000-000000090105', false),
  (901, '00000000-0000-0000-0000-000000090106', true),
  (902, '00000000-0000-0000-0000-000000090107', false),
  (903, '00000000-0000-0000-0000-000000090108', false),
  (904, '00000000-0000-0000-0000-000000090109', false)
) as m (league_id, user_id, is_admin)
join league l on l.id = m.league_id;

insert into league_team_member (league_id, user_id, role) values
  (901, '00000000-0000-0000-0000-000000090101', 'official'),
  (901, '00000000-0000-0000-0000-000000090102', 'timekeeper'),
  (901, '00000000-0000-0000-0000-000000090103', 'placer'),
  (901, '00000000-0000-0000-0000-000000090104', 'caller'),
  (902, '00000000-0000-0000-0000-000000090107', 'official'),
  (903, '00000000-0000-0000-0000-000000090108', 'official'),
  (904, '00000000-0000-0000-0000-000000090109', 'official');

-- Everything a save of heat 1 writes, to show that a refused one wrote none of
-- it. Read as the owner, past row level security.
create function pg_temp.league_state() returns jsonb
language sql security definer as $$
  select jsonb_build_object(
    'entries', (select jsonb_agg(to_jsonb(e) order by e.athlete_no)
                from public.entry e where e.league_id = 901),
    'rows', (select count(*) from public.reconciliation_row where league_id = 901),
    'run_results', (select count(*) from public.run_result where league_id = 901),
    'closed', (select count(*) from public.league_race
               where league_id = 901 and closed_at is not null),
    'audit', (select count(*) from public.audit_log where league_id = 901)
  );
$$;

create temporary table untouched as select pg_temp.league_state() as state;
grant select on untouched to authenticated, anon;

-- A save of heat 1 with #90103 as its Late entry, which every refusal below
-- tries.
create function pg_temp.save_with_90103() returns timestamptz
language sql as $$
  select public.save_reconciliation(901, 1,
    '[{"athlete_no": 90101, "run_time": "02:30.00", "status": "ok"},
      {"athlete_no": 90103, "run_time": "02:31.00", "status": "ok"}]'::jsonb,
    '[{"athlete_no": 90103, "age_category_code": "U13", "age_category_gender": "F"}]'::jsonb);
$$;

---------------------------------------------------------------------------
-- Everyone who can't save a Reconciliation can't add a Late entry this way.
---------------------------------------------------------------------------

set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000090102", "role": "authenticated", "email": "timekeeper@late-save.test"}';
select throws_ok(
  $$ select pg_temp.save_with_90103() $$,
  '42501', 'Only an Official of the League can save a Reconciliation', 'a Timekeeper can''t'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000090103", "role": "authenticated", "email": "placer@late-save.test"}';
select throws_ok(
  $$ select pg_temp.save_with_90103() $$,
  '42501', 'Only an Official of the League can save a Reconciliation', 'a Placer can''t'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000090104", "role": "authenticated", "email": "caller@late-save.test"}';
select throws_ok(
  $$ select pg_temp.save_with_90103() $$,
  '42501', 'Only an Official of the League can save a Reconciliation', 'a Caller can''t'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000090105", "role": "authenticated", "email": "no-team@late-save.test"}';
select throws_ok(
  $$ select pg_temp.save_with_90103() $$,
  '42501', 'Only an Official of the League can save a Reconciliation', 'a Member who isn''t on the League''s team can''t'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000090108", "role": "authenticated", "email": "official-league-3@late-save.test"}';
select throws_ok(
  $$ select pg_temp.save_with_90103() $$,
  '42501', 'Only an Official of the League can save a Reconciliation', 'an Official of another League can''t'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000090107", "role": "authenticated", "email": "official-league-2@late-save.test"}';
select throws_ok(
  $$ select pg_temp.save_with_90103() $$,
  '42501', 'Only an Official of the League can save a Reconciliation', 'an Official of another Organization''s League can''t'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000090109", "role": "authenticated", "email": "official-league-4@late-save.test"}';
select throws_ok(
  $$ select pg_temp.save_with_90103() $$,
  '42501', 'Only an Official of the League can save a Reconciliation', 'an Official of another Association can''t'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select pg_temp.save_with_90103() $$,
  '42501', null, 'someone who is signed out can''t'
);

set local role authenticated;
select is(
  pg_temp.league_state(), (select state from untouched),
  'after every refusal nothing has changed'
);

---------------------------------------------------------------------------
-- When one Late entry is refused, nothing is saved. Each call puts the good
-- Late entry #90103 first.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000090101", "role": "authenticated", "email": "official@late-save.test"}';

create function pg_temp.save_with_90103_and(other jsonb) returns timestamptz
language sql as $$
  select public.save_reconciliation(901, 1,
    jsonb_build_array(
      jsonb_build_object('athlete_no', 90103, 'run_time', '02:31.00', 'status', 'ok'),
      jsonb_build_object('athlete_no', other -> 'athlete_no', 'run_time', '02:32.00', 'status', 'ok')
    ),
    jsonb_build_array(
      '{"athlete_no": 90103, "age_category_code": "U13", "age_category_gender": "F"}'::jsonb,
      other
    ));
$$;

select throws_ok(
  $$ select pg_temp.save_with_90103_and('{"athlete_no": 90102, "age_category_code": "U15", "age_category_gender": "M"}') $$,
  '23505', '#90102 is already on the Start list in heat 2',
  'an athlete on the Start list in another heat is refused'
);
select throws_ok(
  $$ select pg_temp.save_with_90103_and('{"athlete_no": 90106, "age_category_code": "U13", "age_category_gender": "M"}') $$,
  '22023', '#90106 is not an athlete of the Association.',
  'an athlete of another Association is refused'
);
select throws_ok(
  $$ select pg_temp.save_with_90103_and('{"athlete_no": 90199, "age_category_code": "U13", "age_category_gender": "M"}') $$,
  '22023', '#90199 is not an athlete of the Association.',
  'an Athlete number nobody has is refused'
);
select throws_ok(
  $$ select pg_temp.save_with_90103_and('{"athlete_no": 90104, "age_category_code": "U13", "age_category_gender": "F"}') $$,
  '22023', 'Dan Imaginary is stored as male. Choose a matching age category.',
  'an Age category for the other gender is refused'
);
select throws_ok(
  $$ select pg_temp.save_with_90103_and('{"athlete_no": 90104, "age_category_gender": "M"}') $$,
  '22023', 'Choose an age category for #90104.',
  'a Late entry without an Age category is refused'
);
select throws_ok(
  $$ select pg_temp.save_with_90103_and('{"athlete_no": 90104, "age_category_code": "U13"}') $$,
  '22023', 'Choose an age category for #90104.',
  'a Late entry whose Age category has no gender is refused'
);

select throws_ok(
  $$ select public.save_reconciliation(901, 0,
       '[{"athlete_no": 90103, "run_time": "02:31.00", "status": "ok"}]'::jsonb,
       '[{"athlete_no": 90103, "age_category_code": "U13", "age_category_gender": "F"}]'::jsonb) $$,
  '22023', 'Run heat must be a positive whole number.',
  'a Late entry needs a real run heat'
);

-- A save refused after the Late entries were added takes them out again.
select throws_ok(
  $$ select public.save_reconciliation(901, 1,
       '[{"athlete_no": 90103, "run_time": "02:31.00", "status": "gone"}]'::jsonb,
       '[{"athlete_no": 90103, "age_category_code": "U13", "age_category_gender": "F"}]'::jsonb) $$,
  '23514', null,
  'a save that fails on a row is refused'
);
select is(
  pg_temp.league_state(), (select state from untouched),
  'no refused save left a Late entry, a Run result, a row, a close or an audit entry'
);

---------------------------------------------------------------------------
-- The save that goes through.
---------------------------------------------------------------------------

select lives_ok(
  $$ select public.save_reconciliation(901, 1,
       '[{"athlete_no": 90101, "run_time": "02:30.00", "status": "ok"},
         {"athlete_no": 90103, "run_time": "02:31.00", "status": "ok"},
         {"athlete_no": 90104, "run_time": null, "status": "dnf"}]'::jsonb,
       '[{"athlete_no": 90103, "age_category_code": "U13", "age_category_gender": "F"},
         {"athlete_no": 90104, "age_category_code": "U15", "age_category_gender": "M"},
         {"athlete_no": 90101, "age_category_code": "U19", "age_category_gender": "F"}]'::jsonb) $$,
  'an Official saves a Reconciliation with Late entries'
);
select results_eq(
  $$ select athlete_no, run_heat, swim_heat, swim_lane, age_category_code
     from entry where league_id = 901 and athlete_no in (90103, 90104) order by athlete_no $$,
  $$ values (90103, 1, null::integer, null::integer, 'U13'),
            (90104, 1, null, null, 'U15') $$,
  'the Late entries are on the Start list in this heat, with no swim slot'
);
select results_eq(
  $$ select run_heat, swim_heat, swim_lane, age_category_code
     from entry where league_id = 901 and athlete_no = 90101 $$,
  $$ values (1, 3, 4, 'U13') $$,
  'an athlete already on the Start list in this heat is left as they are'
);
select results_eq(
  $$ select athlete_no from run_result where league_id = 901 and run_heat = 1 order by athlete_no $$,
  $$ values (90101), (90103), (90104) $$,
  'the Late entries have their Run results'
);
select isnt_empty(
  $$ select 1 from league_race where league_id = 901 and run_heat = 1 and closed_at is not null $$,
  'the heat is Closed'
);

---------------------------------------------------------------------------
-- A Closed heat takes no Late entry.
---------------------------------------------------------------------------

create temporary table after_save as select pg_temp.league_state() as state;

select throws_ok(
  $$ select public.save_reconciliation(901, 1,
       '[{"athlete_no": 90105, "run_time": "02:33.00", "status": "ok"}]'::jsonb,
       '[{"athlete_no": 90105, "age_category_code": "U13", "age_category_gender": "F"}]'::jsonb) $$,
  '42501', 'Heat 1 is closed. Reopen it to change its Reconciliation.',
  'a save of a Closed heat is refused'
);
select is(
  pg_temp.league_state(), (select state from after_save),
  'and the Start list is unchanged'
);

---------------------------------------------------------------------------
-- An Admin covers Official.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000090106", "role": "authenticated", "email": "admin@late-save.test"}';
select lives_ok(
  $$ select public.save_reconciliation(901, 3,
       '[{"athlete_no": 90105, "run_time": "02:33.00", "status": "ok"}]'::jsonb,
       '[{"athlete_no": 90105, "age_category_code": "U13", "age_category_gender": "F"}]'::jsonb) $$,
  'an Admin saves a Late entry without being on the team'
);
select results_eq(
  $$ select run_heat from entry where league_id = 901 and athlete_no = 90105 $$,
  $$ values (3) $$,
  'and the Late entry is on the Start list'
);
select lives_ok(
  $$ select public.save_reconciliation(901, 4,
       '[{"athlete_no": 90101, "run_time": "02:34.00", "status": "ok"}]'::jsonb, null) $$,
  'a save with null for its Late entries has none'
);

select * from finish();
rollback;
