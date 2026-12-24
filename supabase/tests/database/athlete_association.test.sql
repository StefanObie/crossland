-- Athletes belong to an Association (#31, ADR 0002).
--
-- Associations A and B each hold Athlete number 7 under a different name,
-- and each has one League with that athlete entered.

begin;
create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'member-a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'member-b@example.com');

insert into association (id, name, sport) overriding system value values
  (901, 'Association A', 'biathlon'),
  (902, 'Association B', 'biathlon');

insert into organization_member (organization_id, user_id)
select o.id, m.user_id::uuid
from (values
  (901, '00000000-0000-0000-0000-00000000000a'),
  (902, '00000000-0000-0000-0000-00000000000b')
) as m (association_id, user_id)
join organization o using (association_id);

insert into league (id, name, league_date, season, association_id) overriding system value values
  (901, 'League A', '2026-01-01', 2026, 901),
  (902, 'League B', '2026-01-01', 2026, 902);

insert into league_team_member (league_id, user_id, role) values
  (901, '00000000-0000-0000-0000-00000000000a', 'official'),
  (902, '00000000-0000-0000-0000-00000000000b', 'official');

select lives_ok(
  $$
    insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
      (901, 7, 'Anna of', 'A', 'F'),
      (902, 7, 'Ben of', 'B', 'M')
  $$,
  'two associations can each hold the same athlete number'
);

insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
  (902, 8, 'Only in', 'B', 'M');

insert into entry (league_id, athlete_no, run_heat, swim_heat, swim_lane, age_category_code) values
  (901, 7, 1, 1, 1, 'U13'),
  (902, 7, 1, 1, 1, 'U13');

-- The Association on a league's rows always follows the League, whatever
-- the writer sent, so the athlete is resolved inside the League's
-- Association.

select results_eq(
  $$ select association_id from entry where league_id = 901 $$,
  $$ values (901) $$,
  'an entry takes its league''s association'
);

select throws_ok(
  $$ insert into entry (league_id, association_id, athlete_no, run_heat, swim_heat, swim_lane, age_category_code) values (901, 902, 8, 1, 1, 2, 'U13') $$,
  '23503', null,
  'an entry can''t reference another association''s athlete, even by naming that association'
);

select throws_ok(
  $$ insert into position_capture (id, league_id, run_heat, position, athlete_no, device_id, scanned_at) values ('pc-x', 901, 1, 1, 8, 'dev', now()) $$,
  '23503', null,
  'a position scan resolves the athlete in the league''s association only'
);

select lives_ok(
  $$ insert into position_capture (id, league_id, run_heat, position, athlete_no, device_id, scanned_at) values ('pc-skip', 901, 1, 1, null, 'dev', now()) $$,
  'a Skip still needs no athlete'
);

select throws_ok(
  $$ insert into run_result (league_id, athlete_no, run_heat, run_time, source) values (901, 8, 1, '05:00.00', 'auto') $$,
  '23503', null,
  'a run result resolves the athlete in the league''s association only'
);

select throws_ok(
  $$ insert into swim_result (league_id, athlete_no, event_no, heat, lane, swim_time, source) values (901, 8, 1, 1, 1, '01:00.00', 'import') $$,
  '23503', null,
  'a swim result resolves the athlete in the league''s association only'
);

---------------------------------------------------------------------------
-- An Official of A sees only A's athletes.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select results_eq(
  $$ select full_name from athlete $$,
  $$ values ('Anna of A') $$,
  'a Member of A reads only A''s athletes'
);

select results_eq(
  $$ select a.full_name from entry e join athlete a using (association_id, athlete_no) where e.league_id = 901 $$,
  $$ values ('Anna of A') $$,
  'League A''s entry resolves to A''s athlete 7'
);

select throws_ok(
  $$ insert into athlete (association_id, athlete_no, first_name, last_name, gender) values (902, 9, 'Planted in', 'B', 'M') $$,
  '42501', null,
  'a Member of A can''t add an athlete to B'
);

select is_empty(
  $$ update athlete set last_name = 'Renamed' where association_id = 902 returning 1 $$,
  'a Member of A can''t rename B''s athletes'
);

reset role;

select * from finish();
rollback;
