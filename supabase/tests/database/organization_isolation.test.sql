-- Each Organization keeps its Leagues and people to itself (#98).
--
-- Association 1201 has two Organizations, Fictional High (12011) and Imaginary
-- Club (12012). Each hosts one League, with the same id as the Organization.
-- "high-admin" and "club-admin" are each Admin of their own Organization, and
-- "both-admin" of the two. "timekeeper" is a Member of both and on Fictional
-- High's League team only. "high-member" and "club-member" hold no Role.
-- "association-admin" is a Member of nothing. Association 1202 has one
-- Organization, with an Organization Admin and an Association Admin of its own.

begin;
create extension if not exists pgtap with schema extensions;

select plan(272);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000120101', 'association-admin@isolation.test'),
  ('00000000-0000-0000-0000-000000120102', 'high-admin@isolation.test'),
  ('00000000-0000-0000-0000-000000120103', 'club-admin@isolation.test'),
  ('00000000-0000-0000-0000-000000120104', 'both-admin@isolation.test'),
  ('00000000-0000-0000-0000-000000120105', 'timekeeper@isolation.test'),
  ('00000000-0000-0000-0000-000000120106', 'high-member@isolation.test'),
  ('00000000-0000-0000-0000-000000120107', 'club-member@isolation.test'),
  ('00000000-0000-0000-0000-000000120201', 'other-association-admin@isolation.test'),
  ('00000000-0000-0000-0000-000000120202', 'other-organization-admin@isolation.test');

insert into association (id, name, sport) overriding system value values
  (1201, 'Isolation Association', 'biathlon'),
  (1202, 'Other Isolation Association', 'biathlon');

-- Swapped for ones with known ids.
delete from organization where association_id in (1201, 1202);
insert into organization (id, association_id, name) overriding system value values
  (12011, 1201, 'Fictional High'),
  (12012, 1201, 'Imaginary Club'),
  (12021, 1202, 'Pretend Academy');

insert into association_admin (association_id, user_id) values
  (1201, '00000000-0000-0000-0000-000000120101'),
  (1202, '00000000-0000-0000-0000-000000120201');

insert into organization_member (organization_id, user_id, is_admin) values
  (12011, '00000000-0000-0000-0000-000000120102', true),
  (12012, '00000000-0000-0000-0000-000000120103', true),
  (12011, '00000000-0000-0000-0000-000000120104', true),
  (12012, '00000000-0000-0000-0000-000000120104', true),
  (12011, '00000000-0000-0000-0000-000000120105', false),
  (12012, '00000000-0000-0000-0000-000000120105', false),
  (12011, '00000000-0000-0000-0000-000000120106', false),
  (12012, '00000000-0000-0000-0000-000000120107', false),
  (12021, '00000000-0000-0000-0000-000000120202', true);

insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
  (1201, 90001, 'Ada', 'Fictional', 'F'),
  (1201, 90002, 'Bruno', 'Pretend', 'M');

insert into league (id, association_id, organization_id, name, league_date, season)
overriding system value values
  (12011, 1201, 12011, 'High League', '2026-10-01', 2026),
  (12012, 1201, 12012, 'Club League', '2026-10-08', 2026);

-- Something in every table that holds a League's data, for both Leagues.
insert into entry (league_id, athlete_no, run_heat, swim_heat, swim_lane, age_category_code)
select l, 90001, 1, 1, 1, 'U13' from unnest(array[12011, 12012]) l;
insert into position_capture (id, league_id, run_heat, position, athlete_no, device_id, scanned_at)
select 'position-' || l, l, 1, 1, 90001, 'phone', now() from unnest(array[12011, 12012]) l;
insert into time_capture (id, league_id, run_heat, seq, elapsed_time, device_id, captured_at)
select 'time-' || l, l, 1, 1, '03:00.00', 'phone', now() from unnest(array[12011, 12012]) l;
insert into operator_note (id, league_id, run_heat, anchor, screen, body, device_id, created_at)
select 'note-' || l, l, 1, 0, 'timer', 'Windy', 'phone', now() from unnest(array[12011, 12012]) l;
insert into league_race (league_id, run_heat, started_at)
select l, 1, now() from unnest(array[12011, 12012]) l;
insert into run_result (league_id, athlete_no, run_heat, run_time, source)
select l, 90001, 1, '03:00.00', 'auto' from unnest(array[12011, 12012]) l;
insert into reconciliation_row (league_id, run_heat, row_no, athlete_no, run_time)
select l, 1, 1, 90001, '03:00.00' from unnest(array[12011, 12012]) l;
insert into call_room_check_in (league_id, athlete_no, run_heat)
select l, 90001, 1 from unnest(array[12011, 12012]) l;
insert into swim_call_room_check_in (league_id, athlete_no, swim_heat)
select l, 90001, 1 from unnest(array[12011, 12012]) l;
insert into swim_result (league_id, athlete_no, event_no, heat, lane, swim_time, source)
select l, 90001, 1, 1, 1, '01:00.00', 'import' from unnest(array[12011, 12012]) l;
insert into league_folder (league_id, drive_folder_id)
select l, 'folder' || l from unnest(array[12011, 12012]) l;
insert into medal_presentation (league_id, gender, age_category_code, podium)
select l, 'F', 'U13', '[]' from unnest(array[12011, 12012]) l;
insert into old_address (association_id, organization_id, league_id, address_name)
select 1201, l, l, 'before-2026-10-01' from unnest(array[12011, 12012]) l;
insert into league_team_member (league_id, user_id, role) values
  (12011, '00000000-0000-0000-0000-000000120105', 'timekeeper'),
  (12012, '00000000-0000-0000-0000-000000120107', 'placer');
-- Off the team again, so "club-member" holds no Role now.
update league_team_member set ended_at = now() where league_id = 12012;

-- Every table a row of the League can be in. The team above also wrote to the
-- audit log.
create function pg_temp.league_tables()
returns text[]
language sql
as $$
  select array[
    'entry', 'position_capture', 'time_capture', 'operator_note', 'league_race',
    'run_result', 'reconciliation_row', 'call_room_check_in',
    'swim_call_room_check_in', 'swim_result', 'league_folder',
    'medal_presentation', 'league_team_member', 'old_address', 'audit_log'
  ];
$$;

select set_eq(
  $$ select c.table_name::text from information_schema.columns c
     where c.table_schema = 'public' and c.column_name = 'league_id' and c.table_name <> 'invitation' $$,
  $$ select unnest(pg_temp.league_tables()) $$,
  'no table with a League''s data is left out below'
);

-- What the app's server does when the signed-in user sends an Invitation.
create function pg_temp.invite(target_organization_id integer, email text)
returns uuid
language sql
security definer
as $$
  select public.send_invitation(
    target_organization_id, email, null, null, 'hash-' || gen_random_uuid(), auth.uid()
  );
$$;

---------------------------------------------------------------------------
-- What someone who runs the Organization can do in it.
---------------------------------------------------------------------------

create function pg_temp.runs(who text, target integer, target_member uuid)
returns setof text
language plpgsql
as $$
declare
  place text := who || ', organization ' || target || ': ';
  data_table text;
begin
  -- The League. A new one can only be deleted while nothing points at it, so
  -- this comes before anyone is on the Default team.
  return next results_eq(
    format($q$ insert into league (name, league_date, season, association_id, organization_id)
               values ('New League', '2026-11-01', 2026, 1201, %s) returning organization_id $q$, target),
    array[target], place || 'creates a League and reads it back'
  );
  return next isnt_empty(
    format($q$ update league set name = 'Newer League'
               where organization_id = %s and name = 'New League' returning 1 $q$, target),
    place || 'changes a League'
  );
  return next isnt_empty(
    format($q$ delete from league where organization_id = %s and name = 'Newer League' returning 1 $q$, target),
    place || 'deletes a League'
  );
  foreach data_table in array pg_temp.league_tables() loop
    return next isnt_empty(
      format('select 1 from %I where league_id = %s', data_table, target),
      place || 'reads its League''s ' || data_table
    );
  end loop;
  return next lives_ok(
    format($q$ insert into league_team_member (league_id, user_id, role) values (%s, %L, 'caller') $q$, target, target_member),
    place || 'adds to a League team'
  );
  return next isnt_empty(
    format($q$ update league_team_member set ended_at = now()
               where league_id = %s and role = 'caller' and ended_at is null returning 1 $q$, target),
    place || 'and takes someone off it'
  );

  -- Its people.
  return next isnt_empty(
    format('select 1 from organization_member where organization_id = %s', target),
    place || 'reads the memberships'
  );
  return next isnt_empty(
    format('select 1 from public.organization_members(%s)', target),
    place || 'lists the Members with their emails'
  );
  return next lives_ok(
    format('select public.set_member_admin(%s, %L, true)', target, target_member),
    place || 'makes a Member an Admin'
  );
  return next lives_ok(
    format('select public.set_member_admin(%s, %L, false)', target, target_member),
    place || 'and demotes them'
  );
  return next lives_ok(
    format($q$ insert into default_team_member (organization_id, user_id, role) values (%s, %L, 'placer') $q$, target, target_member),
    place || 'adds to the Default team'
  );
  return next isnt_empty(
    format('delete from default_team_member where organization_id = %s returning 1', target),
    place || 'and takes someone off it'
  );
  return next lives_ok(
    format($q$ select pg_temp.invite(%s, 'invited@isolation.test') $q$, target),
    place || 'sends an Invitation'
  );
  return next lives_ok(
    format($q$ select public.cancel_invitation((
                 select id from invitation where organization_id = %s and cancelled_at is null)) $q$, target),
    place || 'reads and cancels it'
  );
  return next set_eq(
    format('select entity from audit_log where organization_id = %s', target),
    array['member', 'default_team', 'invitation'],
    place || 'reads the audit entries about all of that'
  );
end;
$$;

set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120101", "role": "authenticated", "email": "association-admin@isolation.test"}';
select pg_temp.runs('an Association Admin', 12011, '00000000-0000-0000-0000-000000120106');
select pg_temp.runs('an Association Admin', 12012, '00000000-0000-0000-0000-000000120107');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120104", "role": "authenticated", "email": "both-admin@isolation.test"}';
select pg_temp.runs('an Admin of both', 12011, '00000000-0000-0000-0000-000000120106');
select pg_temp.runs('an Admin of both', 12012, '00000000-0000-0000-0000-000000120107');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120102", "role": "authenticated", "email": "high-admin@isolation.test"}';
select pg_temp.runs('its Admin', 12011, '00000000-0000-0000-0000-000000120106');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120103", "role": "authenticated", "email": "club-admin@isolation.test"}';
select pg_temp.runs('its Admin', 12012, '00000000-0000-0000-0000-000000120107');

---------------------------------------------------------------------------
-- What the Admin of another Organization is refused.
---------------------------------------------------------------------------

reset role;
insert into default_team_member (organization_id, user_id, role) values
  (12011, '00000000-0000-0000-0000-000000120106', 'placer'),
  (12012, '00000000-0000-0000-0000-000000120107', 'placer');
insert into invitation (id, organization_id, email, secret_hash, invited_by, invited_by_email) values
  ('00000000-0000-0000-0000-000000012011', 12011, 'pending@isolation.test', 'hash-high', '00000000-0000-0000-0000-000000120102', 'high-admin@isolation.test'),
  ('00000000-0000-0000-0000-000000012012', 12012, 'pending@isolation.test', 'hash-club', '00000000-0000-0000-0000-000000120103', 'club-admin@isolation.test');

create function pg_temp.kept_out(who text, own integer, other integer, other_member uuid)
returns setof text
language plpgsql
as $$
declare
  place text := who || ', organization ' || other || ': ';
  data_table text;
begin
  return next results_eq(
    'select id from league', array[own], place || 'reads only their own League'
  );
  return next throws_ok(
    format($q$ insert into league (name, league_date, season, association_id, organization_id)
               values ('Sneaky', '2026-11-01', 2026, 1201, %s) $q$, other),
    '42501', null, place || 'can''t create a League'
  );
  return next is_empty(
    format($q$ update league set name = 'Sneaky' where id = %s returning 1 $q$, other),
    place || 'can''t change a League'
  );
  return next is_empty(
    format('delete from league where id = %s returning 1', other),
    place || 'can''t delete a League'
  );
  foreach data_table in array pg_temp.league_tables() loop
    return next is_empty(
      format('select 1 from %I where league_id = %s', data_table, other),
      place || 'can''t read its League''s ' || data_table
    );
  end loop;
  return next throws_ok(
    format($q$ insert into time_capture (id, league_id, run_heat, seq, elapsed_time, device_id, captured_at)
               values ('sneaky', %s, 1, 2, '03:01.00', 'phone', now()) $q$, other),
    '42501', null, place || 'can''t capture in its League'
  );
  return next throws_ok(
    format($q$ insert into league_team_member (league_id, user_id, role) values (%s, %L, 'caller') $q$, other, other_member),
    '42501', null, place || 'can''t add to a League team'
  );
  return next is_empty(
    format('update league_team_member set ended_at = now() where league_id = %s returning 1', other),
    place || 'nor take anyone off it'
  );

  return next set_eq(
    'select organization_id from organization_member', array[own],
    place || 'reads only their own Organization''s memberships'
  );
  return next is_empty(
    format('select 1 from public.organization_members(%s)', other),
    place || 'can''t list the Members'
  );
  return next throws_ok(
    format('select public.set_member_admin(%s, %L, true)', other, other_member),
    '42501', 'Only an Admin can manage Members', place || 'can''t make anyone an Admin'
  );
  return next throws_ok(
    format('select public.remove_member(%s, %L)', other, other_member),
    '42501', 'Only an Admin can manage Members', place || 'can''t remove a Member'
  );
  return next set_eq(
    'select organization_id from default_team_member', array[own],
    place || 'reads only their own Default team'
  );
  return next throws_ok(
    format($q$ insert into default_team_member (organization_id, user_id, role) values (%s, %L, 'caller') $q$, other, other_member),
    '42501', null, place || 'can''t add to the Default team'
  );
  return next is_empty(
    format('delete from default_team_member where organization_id = %s returning 1', other),
    place || 'nor take anyone off it'
  );
  return next set_eq(
    'select organization_id from invitation', array[own],
    place || 'reads only their own Invitations'
  );
  return next throws_ok(
    format($q$ select pg_temp.invite(%s, 'sneaky@isolation.test') $q$, other),
    '42501', 'Only an Admin can invite Members', place || 'can''t send an Invitation'
  );
  return next throws_ok(
    format($q$ select public.cancel_invitation('00000000-0000-0000-0000-0000000%s') $q$, other),
    'P0002', 'No such pending invitation', place || 'nor cancel one'
  );
  return next set_eq(
    'select organization_id from audit_log where organization_id is not null', array[own],
    place || 'reads only audit entries about their own Organization'
  );
end;
$$;

set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120102", "role": "authenticated", "email": "high-admin@isolation.test"}';
select pg_temp.kept_out('an Admin of 12011', 12011, 12012, '00000000-0000-0000-0000-000000120107');
select throws_ok(
  $$ insert into league (name, league_date, season, association_id, organization_id)
     values ('Sneaky', '2026-11-01', 2026, 1202, 12011) $$,
  '23503', null, 'an Admin can''t put their Organization''s League in another Association'
);
select results_eq(
  $$ select athlete_no from athlete order by 1 $$, array[90001, 90002],
  'one Organization Admin reads the Association''s athletes'
);
select lives_ok(
  $$ insert into athlete (association_id, athlete_no, first_name, last_name, gender)
     values (1201, 90003, 'Cora', 'Madeup', 'F') $$,
  'and adds one'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120103", "role": "authenticated", "email": "club-admin@isolation.test"}';
select pg_temp.kept_out('an Admin of 12012', 12012, 12011, '00000000-0000-0000-0000-000000120106');
select results_eq(
  $$ select athlete_no from athlete order by 1 $$, array[90001, 90002, 90003],
  'the other Organization Admin reads the same athletes, also the new one'
);
select lives_ok(
  $$ insert into athlete (association_id, athlete_no, first_name, last_name, gender)
     values (1201, 90004, 'Dirk', 'Invented', 'M') $$,
  'and adds one'
);

---------------------------------------------------------------------------
-- Audit entries that name no Organization.
---------------------------------------------------------------------------

-- An entry about a Member from before entries named their Organization, one
-- about an Invitation to be Association Admin, and one about an athlete.
reset role;
insert into audit_log (association_id, actor, entity, action)
select a, 'someone', entity, 'unnamed'
from unnest(array[1201, 1202]) a,
     unnest(array['member', 'default_team', 'invitation', 'athlete']) entity;
set local role authenticated;

select results_eq(
  $$ select entity from audit_log where action = 'unnamed' $$, array['athlete'],
  'with two Organizations, an Organization Admin reads the one about an athlete only'
);
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120101", "role": "authenticated", "email": "association-admin@isolation.test"}';
select set_eq(
  $$ select entity from audit_log where action = 'unnamed' $$,
  array['member', 'default_team', 'invitation', 'athlete'],
  'an Association Admin reads them all'
);
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120202", "role": "authenticated", "email": "other-organization-admin@isolation.test"}';
select set_eq(
  $$ select entity from audit_log where action = 'unnamed' $$,
  array['member', 'default_team', 'invitation', 'athlete'],
  'and with one Organization, so does its Admin'
);

---------------------------------------------------------------------------
-- A Member with a Role on one League's team.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120105", "role": "authenticated", "email": "timekeeper@isolation.test"}';

select results_eq(
  $$ select id from league $$, array[12011],
  'a Timekeeper sees their League and not the other, though a Member of both Organizations'
);
select results_eq(
  $$ select league_id from time_capture $$, array[12011], 'and only what is captured in it'
);
select set_eq(
  $$ select athlete_no from athlete $$, array[90001, 90002, 90003, 90004],
  'and the Association''s athletes'
);
select set_eq(
  $$ select organization_id from organization_member $$, array[12011, 12012],
  'and who belongs to each of their Organizations'
);
select is_empty(
  $$ update league set name = 'Sneaky' returning 1 $$, 'but changes no League'
);

---------------------------------------------------------------------------
-- A Member without a Role.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120106", "role": "authenticated", "email": "high-member@isolation.test"}';

select set_eq(
  $$ select user_id, is_admin from organization_member $$,
  $$ values
       ('00000000-0000-0000-0000-000000120102'::uuid, true),
       ('00000000-0000-0000-0000-000000120104'::uuid, true),
       ('00000000-0000-0000-0000-000000120105'::uuid, false),
       ('00000000-0000-0000-0000-000000120106'::uuid, false) $$,
  'a Member without a Role reads who belongs to their own Organization only'
);
select results_eq(
  $$ select user_id from association_admin $$,
  array['00000000-0000-0000-0000-000000120101'::uuid],
  'and who the Association Admins are'
);
select is_empty($$ select 1 from public.organization_members(12011) $$, 'but not anyone''s email');
select is_empty($$ select 1 from public.organization_members(12012) $$, 'in either Organization');
select is_empty($$ select 1 from league $$, 'no League');
select is_empty($$ select 1 from league_team_member $$, 'no League team');
select is_empty($$ select 1 from default_team_member $$, 'no Default team');
select is_empty($$ select 1 from invitation $$, 'no Invitations');
select is_empty($$ select 1 from audit_log $$, 'no audit entries');
select is_empty($$ select 1 from athlete $$, 'and no athletes');
select throws_ok(
  $$ insert into league (name, league_date, season, association_id, organization_id)
     values ('Sneaky', '2026-11-01', 2026, 1201, 12011) $$,
  '42501', null, 'and can''t create a League in their own Organization'
);

---------------------------------------------------------------------------
-- An Association Admin of another Association, and someone signed out.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000120201", "role": "authenticated", "email": "other-association-admin@isolation.test"}';

select is_empty($$ select 1 from league $$, 'another Association''s Admin reads none of its Leagues');
select is_empty(
  $$ select 1 from organization_member where organization_id in (12011, 12012) $$,
  'nor its memberships'
);
select throws_ok(
  $$ insert into league (name, league_date, season, association_id, organization_id)
     values ('Sneaky', '2026-11-01', 2026, 1201, 12012) $$,
  '42501', null, 'nor creates a League there'
);
select throws_ok(
  $$ select pg_temp.invite(12012, 'sneaky@isolation.test') $$,
  '42501', 'Only an Admin can invite Members', 'nor invites anyone'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok($$ select 1 from league $$, '42501', null, 'signed out: no Leagues');
select throws_ok($$ select 1 from organization_member $$, '42501', null, 'signed out: no memberships');
select throws_ok($$ select 1 from audit_log $$, '42501', null, 'signed out: no audit entries');

reset role;

select * from finish();
rollback;
