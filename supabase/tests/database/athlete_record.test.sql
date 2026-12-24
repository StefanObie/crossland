-- Entries, position scans, Run results and swim results point at a permanent
-- athlete record (#62, ADR 0002).
--
-- Associations 971 and 972 both use Athlete number 90001, for different
-- people, and each has one League. League 971's team has an Official, a Placer
-- who was removed an hour ago, and a Caller. Association 972 has an Admin.

begin;
create extension if not exists pgtap with schema extensions;

select plan(30);

-- Before the fixtures: rows that were there already, such as the seeded ones.
-- Counts rows that don't point at the athlete with their number in their
-- League's Association.
create function pg_temp.wrong_rows() returns bigint language sql as $$
  select count(*)
  from (
    select league_id, athlete_no, athlete_id from entry
    union all select league_id, athlete_no, athlete_id from position_capture
    union all select league_id, athlete_no, athlete_id from run_result
    union all select league_id, athlete_no, athlete_id from swim_result
  ) r
  join league l on l.id = r.league_id
  left join athlete a on a.id = r.athlete_id
  where (a.association_id, a.athlete_no) is distinct from
    (case when r.athlete_no is not null then l.association_id end, r.athlete_no)
$$;

select is(pg_temp.wrong_rows(), 0::bigint, 'every row already stored points at its athlete');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000097101', 'official@record.test'),
  ('00000000-0000-0000-0000-000000097102', 'removed-placer@record.test'),
  ('00000000-0000-0000-0000-000000097103', 'caller@record.test'),
  ('00000000-0000-0000-0000-000000097104', 'other-admin@record.test');

insert into association (id, name, sport) overriding system value values
  (971, 'Record Association', 'biathlon'),
  (972, 'Other Association', 'biathlon');

insert into organization_member (organization_id, user_id, is_admin)
select o.id, m.user_id::uuid, m.is_admin
from (values
  (971, '00000000-0000-0000-0000-000000097101', false),
  (971, '00000000-0000-0000-0000-000000097102', false),
  (971, '00000000-0000-0000-0000-000000097103', false),
  (972, '00000000-0000-0000-0000-000000097104', true)
) as m (association_id, user_id, is_admin)
join organization o using (association_id);

insert into league (id, name, league_date, season, association_id) overriding system value values
  (970, 'Earlier League', '2026-01-01', 2026, 971),
  (971, 'Record League', '2026-02-01', 2026, 971),
  (972, 'Other League', '2026-02-01', 2026, 972);

alter table league_team_member disable trigger league_team_member_keeps_history;
insert into league_team_member (league_id, user_id, role, started_at, ended_at) values
  (971, '00000000-0000-0000-0000-000000097101', 'official', now() - interval '2 hours', null),
  (971, '00000000-0000-0000-0000-000000097102', 'placer', now() - interval '2 hours', now() - interval '1 hour'),
  (971, '00000000-0000-0000-0000-000000097103', 'caller', now() - interval '2 hours', null);
alter table league_team_member enable trigger league_team_member_keeps_history;

insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
  (971, 90001, 'Ada', 'Fictional', 'F'),
  (971, 90002, 'Bruno', 'Pretend', 'M'),
  (972, 90001, 'Cora', 'Madeup', 'F'),
  (972, 90009, 'Only In', 'Other', 'M');

insert into entry (league_id, athlete_no, run_heat, age_category_code) values
  (970, 90002, 1, 'U13'),
  (971, 90001, 1, 'U13'),
  (972, 90001, 1, 'U13');

select results_eq(
  $$ select e.league_id, a.full_name from entry e join athlete a on a.id = e.athlete_id
     where e.league_id in (971, 972) order by e.league_id $$,
  $$ values (971, 'Ada Fictional'), (972, 'Cora Madeup') $$,
  'entries with the same Athlete number point at the athlete of their own League''s Association'
);

---------------------------------------------------------------------------
-- An Official adds an athlete, a Late entry and swim results. Each write
-- also tries to name Association 972's athlete.
---------------------------------------------------------------------------

create temporary table other_athlete as
  select id from athlete where association_id = 972 and athlete_no = 90001;
grant select on other_athlete to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000097101", "email": "official@record.test", "role": "authenticated"}';

select lives_ok(
  $$ insert into athlete (association_id, athlete_no, first_name, last_name, gender)
     values (971, 90003, 'Dara', 'Invented', 'F') $$,
  'an Official adds an athlete without an internal number'
);
select lives_ok(
  $$ insert into entry (league_id, athlete_no, run_heat, age_category_code, athlete_id)
     select 971, 90003, 1, 'U13', id from other_athlete $$,
  'an Official adds a Late entry, naming another athlete''s internal number'
);
select results_eq(
  $$ select a.full_name from entry e join athlete a on a.id = e.athlete_id
     where e.league_id = 971 and e.athlete_no = 90003 $$,
  $$ values ('Dara Invented') $$,
  'the Late entry points at the athlete with its Athlete number'
);
select lives_ok(
  $$ update entry set athlete_id = (select id from other_athlete)
     where league_id = 971 and athlete_no = 90003 $$,
  'an Official updates the entry with another athlete''s internal number'
);
select results_eq(
  $$ select a.full_name from entry e join athlete a on a.id = e.athlete_id
     where e.league_id = 971 and e.athlete_no = 90003 $$,
  $$ values ('Dara Invented') $$,
  'and the entry still points at its own athlete'
);

select lives_ok(
  $$ insert into swim_result (league_id, athlete_no, event_no, heat, lane, swim_time, source, athlete_id)
     select 971, 90001, 1, 1, 1, '01:00.00', 'import', id from other_athlete $$,
  'an Official saves a swim result, naming another athlete''s internal number'
);
select results_eq(
  $$ select a.full_name from swim_result s join athlete a on a.id = s.athlete_id where s.league_id = 971 $$,
  $$ values ('Ada Fictional') $$,
  'the swim result points at the athlete with its Athlete number'
);
select lives_ok(
  $$ update swim_result set athlete_id = (select id from other_athlete) where league_id = 971 $$,
  'an Official updates the swim result with another athlete''s internal number'
);
select results_eq(
  $$ select a.full_name from swim_result s join athlete a on a.id = s.athlete_id where s.league_id = 971 $$,
  $$ values ('Ada Fictional') $$,
  'and the swim result still points at its own athlete'
);

-- 90002 has no entry in this League, so theirs is an Off-roster run.
select lives_ok(
  $$ select public.save_reconciliation(971, 1, '[
       {"athlete_no": 90002, "run_time": "03:00.00"},
       {"athlete_no": 90001, "run_time": "03:10.00"},
       {"athlete_no": null, "run_time": "03:20.00"}
     ]') $$,
  'an Official saves a Reconciliation'
);
select results_eq(
  $$ select a.full_name from run_result r join athlete a on a.id = r.athlete_id
     where r.league_id = 971 order by r.run_time $$,
  $$ values ('Bruno Pretend'), ('Ada Fictional') $$,
  'each Run result points at its athlete, also one who isn''t on the Start list'
);

select throws_ok(
  $$ insert into entry (league_id, athlete_no, run_heat, age_category_code) values (971, 90009, 1, 'U13') $$,
  '23503', null,
  'an Athlete number only another Association uses is refused'
);
select throws_ok(
  $$ insert into athlete (id, association_id, athlete_no, first_name, last_name, gender)
     overriding system value values (99999999, 971, 90004, 'Eve', 'Pretend', 'F') $$,
  '42501', null,
  'an Official can''t choose an athlete''s internal number'
);

---------------------------------------------------------------------------
-- A phone that was offline syncs after its Placer was removed, when they can
-- no longer read athletes.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000097102", "role": "authenticated"}';

select is_empty($$ select 1 from athlete $$, 'the removed Placer can''t read any athlete');
select lives_ok(
  $$ insert into position_capture (id, league_id, run_heat, position, athlete_no, device_id, scanned_at) values
       ('ar-scan', 971, 2, 1, 90001, 'dev', now() - interval '90 minutes'),
       ('ar-skip', 971, 2, 2, null, 'dev', now() - interval '90 minutes')
     on conflict (id) do update set voided = excluded.voided $$,
  'a late scan and a late Skip sync with only an Athlete number'
);
select lives_ok(
  $$ insert into position_capture (id, league_id, run_heat, position, athlete_no, device_id, scanned_at, athlete_id)
     select v.id, 971, 2, v.position, v.athlete_no, 'dev', now() - interval '90 minutes', o.id
     from other_athlete o, (values ('ar-scan-named', 3, 90002), ('ar-skip-named', 4, null)) v (id, position, athlete_no) $$,
  'so do a scan and a Skip that name another athlete''s internal number'
);
select lives_ok(
  $$ update position_capture set voided = true, athlete_id = (select id from other_athlete)
     where id = 'ar-skip' $$,
  'and a void of the Skip that names one'
);

reset role;

select results_eq(
  $$ select p.id, a.full_name, p.athlete_id is null
     from position_capture p left join athlete a on a.id = p.athlete_id
     where p.league_id = 971 order by p.position $$,
  $$ values
    ('ar-scan', 'Ada Fictional', false),
    ('ar-skip', null, true),
    ('ar-scan-named', 'Bruno Pretend', false),
    ('ar-skip-named', null, true) $$,
  'scans point at the athlete with their Athlete number, and Skips at none'
);

---------------------------------------------------------------------------
-- A Caller adds a Late entry on check-in.
---------------------------------------------------------------------------

update league_race set closed_at = null, closed_by = null where league_id = 971;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000097103", "role": "authenticated"}';

select lives_ok(
  $$ select public.check_in_late_entry(971, 90002, 1) $$,
  'a Caller adds a Late entry on check-in'
);
select results_eq(
  $$ select a.full_name from entry e join athlete a on a.id = e.athlete_id
     where e.league_id = 971 and e.athlete_no = 90002 $$,
  $$ values ('Bruno Pretend') $$,
  'and it points at the athlete with its Athlete number'
);

---------------------------------------------------------------------------
-- Another Association can't read, write or find out more than before.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000097104", "role": "authenticated"}';

select throws_ok(
  $$ insert into entry (league_id, athlete_no, run_heat, age_category_code) values (971, 90003, 1, 'U13') $$,
  '42501', null,
  'another Association''s Admin is refused an entry for an Athlete number in use'
);
select throws_ok(
  $$ insert into entry (league_id, athlete_no, run_heat, age_category_code) values (971, 90099, 1, 'U13') $$,
  '42501', null,
  'and refused the same way for one that isn''t, so the answer tells them nothing'
);
select throws_ok(
  $$ insert into position_capture (id, league_id, run_heat, position, athlete_no, device_id, scanned_at)
     values ('ar-other', 971, 1, 1, 90099, 'dev', now()) $$,
  '42501', null,
  'and for a position scan'
);
select results_eq(
  $$ select full_name from athlete order by athlete_no $$,
  $$ values ('Cora Madeup'), ('Only In Other') $$,
  'another Association''s Admin reads only their own athletes'
);
select throws_ok(
  $$ update athlete set id = default where association_id = 972 $$,
  '42501', null,
  'an Admin can''t change an internal number'
);

set local role anon;
select throws_ok(
  $$ select athlete_id from entry $$,
  '42501', null,
  'signed out, nobody reads an internal number'
);

reset role;

select is(pg_temp.wrong_rows(), 0::bigint, 'after all of this, every row points at its athlete');

---------------------------------------------------------------------------
-- The results never return it.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000097101", "role": "authenticated"}';

select set_eq(
  $$ select distinct k from (
       select public.league_medals(971) -> 'athletes' as athletes
       union all
       select public.league_results('record-association-record-league') -> 'athletes'
     ) r, jsonb_array_elements(athletes) a, jsonb_object_keys(a) k $$,
  array[
    'athlete_no', 'full_name', 'gender', 'age_category_code', 'run_time', 'swim_time',
    'bonus_points', 'missing_age', 'roster_heat_closed'
  ],
  'neither league_results nor league_medals returns the internal number'
);

select * from finish();
rollback;
