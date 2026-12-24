-- Reopening a Closed heat (#84, ADR 0001): the close is cleared and the reason
-- saved together, or neither happens, and nothing else closes, reopens or
-- deletes a Closed heat.
--
-- Association A runs Leagues 1 and 4, and its second Organization runs League
-- 2. Association B runs League 3. In League 1, heats 1 to 3 are Closed, heat 4 is
-- running and heat 5 hasn't started.

begin;
create extension if not exists pgtap with schema extensions;

select plan(30);

insert into association (id, name, sport) overriding system value values
  (841, 'Reopen Association', 'biathlon'),
  (842, 'Other Association', 'biathlon');

insert into organization (id, association_id, name) overriding system value values
  (8412, 841, 'Second Organization');

insert into league (id, name, league_date, season, association_id, organization_id) overriding system value values
  (841, 'League 1', '2027-02-01', 2027, 841,
    (select id from organization where association_id = 841 and id <> 8412)),
  (842, 'League 2', '2027-02-01', 2027, 841, 8412),
  (843, 'League 3', '2027-02-01', 2027, 842,
    (select id from organization where association_id = 842)),
  (844, 'League 4', '2027-02-08', 2027, 841,
    (select id from organization where association_id = 841 and id <> 8412));

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000084101', 'official@reopen.test'),
  ('00000000-0000-0000-0000-000000084102', 'timekeeper@reopen.test'),
  ('00000000-0000-0000-0000-000000084103', 'placer@reopen.test'),
  ('00000000-0000-0000-0000-000000084104', 'caller@reopen.test'),
  ('00000000-0000-0000-0000-000000084105', 'no-team@reopen.test'),
  ('00000000-0000-0000-0000-000000084106', 'admin@reopen.test'),
  ('00000000-0000-0000-0000-000000084107', 'official-league-2@reopen.test'),
  ('00000000-0000-0000-0000-000000084108', 'official-league-3@reopen.test'),
  ('00000000-0000-0000-0000-000000084109', 'official-league-4@reopen.test');

insert into organization_member (organization_id, user_id, is_admin)
select l.organization_id, m.user_id::uuid, m.is_admin
from (values
  (841, '00000000-0000-0000-0000-000000084101', false),
  (841, '00000000-0000-0000-0000-000000084102', false),
  (841, '00000000-0000-0000-0000-000000084103', false),
  (841, '00000000-0000-0000-0000-000000084104', false),
  (841, '00000000-0000-0000-0000-000000084105', false),
  (841, '00000000-0000-0000-0000-000000084106', true),
  (842, '00000000-0000-0000-0000-000000084107', false),
  (843, '00000000-0000-0000-0000-000000084108', false),
  (844, '00000000-0000-0000-0000-000000084109', false)
) as m (league_id, user_id, is_admin)
join league l on l.id = m.league_id;

insert into league_team_member (league_id, user_id, role) values
  (841, '00000000-0000-0000-0000-000000084101', 'official'),
  (841, '00000000-0000-0000-0000-000000084102', 'timekeeper'),
  (841, '00000000-0000-0000-0000-000000084103', 'placer'),
  (841, '00000000-0000-0000-0000-000000084104', 'caller'),
  (842, '00000000-0000-0000-0000-000000084107', 'official'),
  (843, '00000000-0000-0000-0000-000000084108', 'official'),
  (844, '00000000-0000-0000-0000-000000084109', 'official');

insert into league_race (league_id, run_heat, started_at, device_id, closed_at, closed_by) values
  (841, 1, '2027-02-01 08:00+00', 'dev', '2027-02-01 08:30+00', 'closer@reopen.test'),
  (841, 2, '2027-02-01 09:00+00', 'dev', '2027-02-01 09:30+00', 'closer@reopen.test'),
  (841, 3, '2027-02-01 10:00+00', 'dev', '2027-02-01 10:30+00', 'closer@reopen.test'),
  (841, 4, '2027-02-01 11:00+00', 'dev', null, null);

---------------------------------------------------------------------------
-- An Official reopens a heat with a reason.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000084101", "role": "authenticated", "email": "official@reopen.test"}';

select lives_ok(
  $$ select public.reopen_heat(841, 1, 'Two athletes were swapped') $$,
  'an Official reopens a heat with a reason'
);
select results_eq(
  $$ select started_at, closed_at, closed_by from league_race where league_id = 841 and run_heat = 1 $$,
  $$ values ('2027-02-01 08:00+00'::timestamptz, null::timestamptz, null::text) $$,
  'the close is cleared and the start stays'
);
select results_eq(
  $$ select actor, entity, action, reason, (before ->> 'run_heat')::integer,
            (before ->> 'closed_at')::timestamptz, before ->> 'closed_by', after ->> 'closed_at'
     from audit_log where league_id = 841 and entity = 'league_race' $$,
  $$ values ('official@reopen.test', 'league_race', 'reopen', 'Two athletes were swapped', 1,
             '2027-02-01 08:30+00'::timestamptz, 'closer@reopen.test', null::text) $$,
  'one audit entry holds who reopened it, the reason and the earlier close'
);

select lives_ok(
  $$ select public.reopen_heat(841, 1, 'Again') $$,
  'reopening an open heat is not an error'
);
select lives_ok(
  $$ select public.reopen_heat(841, 5, 'Never started') $$,
  'reopening a heat that never started is not an error'
);
select is(
  (select count(*)::integer from audit_log where league_id = 841 and entity = 'league_race'),
  1,
  'reopening an open heat writes no audit entry'
);

---------------------------------------------------------------------------
-- A heat stays Closed without a reason, or when the reason can't be saved.
---------------------------------------------------------------------------

select throws_ok(
  $$ select public.reopen_heat(841, 2, '') $$,
  '22023', null, 'an empty reason is refused'
);
select throws_ok(
  $$ select public.reopen_heat(841, 2, E' \t\n ') $$,
  '22023', null, 'a reason with only spaces is refused'
);
select throws_ok(
  $$ select public.reopen_heat(841, 2, null) $$,
  '22023', null, 'a missing reason is refused'
);

reset role;
alter table audit_log add constraint audit_log_refuses_reopen
  check (action <> 'reopen') not valid;
set local role authenticated;

select throws_ok(
  $$ select public.reopen_heat(841, 2, 'Two athletes were swapped') $$,
  '23514', null, 'reopening fails when its audit entry can''t be written'
);

reset role;
alter table audit_log drop constraint audit_log_refuses_reopen;
set local role authenticated;

---------------------------------------------------------------------------
-- An Official can't close, reopen or delete a Closed heat directly, and
-- still does what a Timekeeper does.
---------------------------------------------------------------------------

select throws_ok(
  $$ update league_race set closed_at = null, closed_by = null where league_id = 841 and run_heat = 2 $$,
  '42501', null, 'an Official can''t reopen a heat directly'
);
select throws_ok(
  $$ update league_race set closed_by = 'someone else' where league_id = 841 and run_heat = 2 $$,
  '42501', null, 'an Official can''t change who closed a heat'
);
select throws_ok(
  $$ update league_race set closed_at = now(), closed_by = 'official' where league_id = 841 and run_heat = 4 $$,
  '42501', null, 'an Official can''t close a heat directly'
);
select throws_ok(
  $$ insert into league_race (league_id, run_heat, closed_at, closed_by) values (841, 5, now(), 'official') $$,
  '42501', null, 'an Official can''t close a heat that never started directly'
);
select is_empty(
  $$ update league_race set started_at = now() where league_id = 841 and run_heat = 2 returning 1 $$,
  'an Official can''t change a Closed heat''s start'
);
select is_empty(
  $$ delete from league_race where league_id = 841 and run_heat = 2 returning 1 $$,
  'an Official can''t delete a Closed heat'
);
select lives_ok(
  $$ insert into league_race (league_id, run_heat, started_at, device_id) values (841, 5, now(), 'dev')
     on conflict (league_id, run_heat) do nothing $$,
  'an Official starts a heat'
);
select isnt_empty(
  $$ update league_race set started_at = now(), device_id = 'dev-2' where league_id = 841 and run_heat = 1 returning 1 $$,
  'an Official fills in the start of a reopened heat'
);
select isnt_empty(
  $$ delete from league_race where league_id = 841 and run_heat = 5 returning 1 $$,
  'an Official resets an open heat'
);

---------------------------------------------------------------------------
-- Everyone else is refused.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000084102", "role": "authenticated", "email": "timekeeper@reopen.test"}';
select throws_ok(
  $$ select public.reopen_heat(841, 2, 'reason') $$,
  '42501', 'Only an Official of the League can reopen a heat', 'a Timekeeper can''t reopen a heat'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000084103", "role": "authenticated", "email": "placer@reopen.test"}';
select throws_ok(
  $$ select public.reopen_heat(841, 2, 'reason') $$,
  '42501', 'Only an Official of the League can reopen a heat', 'a Placer can''t reopen a heat'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000084104", "role": "authenticated", "email": "caller@reopen.test"}';
select throws_ok(
  $$ select public.reopen_heat(841, 2, 'reason') $$,
  '42501', 'Only an Official of the League can reopen a heat', 'a Caller can''t reopen a heat'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000084105", "role": "authenticated", "email": "no-team@reopen.test"}';
select throws_ok(
  $$ select public.reopen_heat(841, 2, 'reason') $$,
  '42501', 'Only an Official of the League can reopen a heat', 'a Member who isn''t on the League''s team can''t reopen a heat'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000084109", "role": "authenticated", "email": "official-league-4@reopen.test"}';
select throws_ok(
  $$ select public.reopen_heat(841, 2, 'reason') $$,
  '42501', 'Only an Official of the League can reopen a heat', 'an Official of another League can''t reopen a heat'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000084107", "role": "authenticated", "email": "official-league-2@reopen.test"}';
select throws_ok(
  $$ select public.reopen_heat(841, 2, 'reason') $$,
  '42501', 'Only an Official of the League can reopen a heat', 'an Official of another Organization''s League can''t reopen a heat'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000084108", "role": "authenticated", "email": "official-league-3@reopen.test"}';
select throws_ok(
  $$ select public.reopen_heat(841, 2, 'reason') $$,
  '42501', 'Only an Official of the League can reopen a heat', 'an Official of another Association can''t reopen a heat'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select public.reopen_heat(841, 2, 'reason') $$,
  '42501', null, 'someone who is signed out can''t reopen a heat'
);

reset role;
select results_eq(
  $$ select closed_at, closed_by from league_race where league_id = 841 and run_heat = 2 $$,
  $$ values ('2027-02-01 09:30+00'::timestamptz, 'closer@reopen.test') $$,
  'after every refusal the heat is still Closed, as it was'
);
select is(
  (select count(*)::integer from audit_log where league_id = 841 and entity = 'league_race'),
  1,
  'no refusal wrote an audit entry'
);

---------------------------------------------------------------------------
-- An Admin covers Official.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000084106", "role": "authenticated", "email": "admin@reopen.test"}';
select public.reopen_heat(841, 3, 'Late correction');
select results_eq(
  $$ select r.closed_at is null, a.actor, a.reason
     from league_race r join audit_log a on a.league_id = r.league_id and (a.before ->> 'run_heat')::integer = r.run_heat
     where r.league_id = 841 and r.run_heat = 3 $$,
  $$ values (true, 'admin@reopen.test', 'Late correction') $$,
  'an Admin reopens a heat without being on the team'
);

select * from finish();
rollback;
