-- Heats, their Run results and their Reconciliation.

-- Heat-level timer start, kept separate from time_capture: this isn't a
-- finisher row, it's the clock anchor every elapsed_time in the heat is
-- measured against. One row per heat — upserted, not appended, so a second
-- operator (or the same operator after a refresh/dropped phone) reads the
-- same start instead of racing to create their own.
--
-- It also holds whether the heat is closed (ADR 0001): saving a heat's
-- reconciliation sets closed_at/closed_by, and there is no separate publish
-- gate. Reopening clears both, and the reason goes to audit_log. Only
-- save_reconciliation and reopen_heat, below, write these two columns.
create table league_race (
  league_id integer not null references league (id),
  run_heat integer not null,
  started_at timestamptz,
  device_id text,
  closed_at timestamptz,
  closed_by text,
  primary key (league_id, run_heat)
);

alter table league_race enable row level security;
grant select, delete on league_race to authenticated;
-- Not closed_at and closed_by. The policies below already protect a Closed
-- heat's row, but by matching no rows, which looks like success to the caller.
-- Without the grant, closing or reopening a heat directly is an error.
grant insert (league_id, run_heat, started_at, device_id) on league_race to authenticated;
grant update (league_id, run_heat, started_at, device_id) on league_race to authenticated;

-- Derived, overridable result. Every mutation here is either
-- 'auto' (from reconciling captures) or 'manual' (an operator override),
-- and never touches position_capture/time_capture.
create table run_result (
  league_id integer not null references league (id),
  association_id integer not null default 0,
  athlete_no integer not null,
  athlete_id integer not null default 0,
  run_heat integer not null,
  run_time text check (run_time ~ '^\d{2}:\d{2}\.\d{2}$'),
  run_time_cs integer generated always as (
    case when run_time is null then null else
      substring(run_time from 1 for 2)::int * 6000
      + substring(run_time from 4 for 2)::int * 100
      + substring(run_time from 7 for 2)::int
    end
  ) stored,
  status text not null default 'ok', -- ok | dns | dnf | dq
  source text not null,              -- auto | manual
  overridden_by text,
  override_reason text,
  primary key (league_id, athlete_no, run_heat),
  constraint run_result_athlete_fkey foreign key (athlete_id, association_id, athlete_no)
    references athlete (id, association_id, athlete_no)
);

alter table run_result enable row level security;
grant select on run_result to authenticated;

create trigger run_result_set_association
  before insert or update on run_result
  for each row execute function private.set_association_from_league();

create trigger run_result_set_athlete_id
  before insert or update on run_result
  for each row execute function private.set_athlete_id();

create index run_result_athlete_idx on run_result (athlete_id);

create index run_result_run_heat_idx
  on run_result (league_id, run_heat);

-- A heat's Reconciliation as an official last saved it (ADR 0006): its rows
-- in order, each with the Captures it came from (none for a row the official
-- added). Once a heat is saved, Reconcile opens from these rows, not from the
-- Captures. Written only by save_reconciliation, below.
create table reconciliation_row (
  league_id integer not null references league (id),
  run_heat integer not null,
  row_no integer not null,
  athlete_no integer,
  run_time text check (run_time ~ '^\d{2}:\d{2}\.\d{2}$'),
  status text not null default 'ok' check (status in ('ok', 'dns', 'dnf', 'dq')),
  position_capture_id text references position_capture (id),
  time_capture_id text references time_capture (id),
  primary key (league_id, run_heat, row_no)
);

alter table reconciliation_row enable row level security;
grant select on reconciliation_row to authenticated;

create policy "Officials can read their leagues' reconciliations"
  on reconciliation_row for select
  to authenticated
  using (private.has_league_role(league_id, 'official'));

-- A Timekeeper, and so an Official, starts, fills in and resets a heat's
-- clock, but only while the heat is open. Nobody writes to a Closed heat.
create policy "Team members can read their leagues' heats"
  on league_race for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Timekeepers can start heats"
  on league_race for insert
  to authenticated
  with check (private.has_league_role(league_id, 'timekeeper') and closed_at is null);

create policy "Timekeepers can fill in open heats"
  on league_race for update
  to authenticated
  using (private.has_league_role(league_id, 'timekeeper') and closed_at is null)
  with check (private.has_league_role(league_id, 'timekeeper') and closed_at is null);

create policy "Timekeepers can reset open heats"
  on league_race for delete
  to authenticated
  using (private.has_league_role(league_id, 'timekeeper') and closed_at is null);

-- A heat's Run results are exactly the athletes in its saved Reconciliation
-- (ADR 0006), so they are only written by save_reconciliation.
create policy "Officials can read their leagues' run results"
  on run_result for select
  to authenticated
  using (private.has_league_role(league_id, 'official'));

-- Whether a heat has been closed by an Official (ADR 0001).
create function private.heat_is_closed(target_league_id integer, target_run_heat integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.league_race r
    where r.league_id = target_league_id
      and r.run_heat = target_run_heat
      and r.closed_at is not null
  );
$$;

-- Every phone subscribes to league_race so its capture screens stop or
-- resume taking captures as soon as a heat closes or reopens.
alter publication supabase_realtime add table league_race;

-- A heat's saved Reconciliation and Run results, for save_reconciliation's
-- audit entry.
create function private.reconciliation_state(target_league_id integer, target_run_heat integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reconciliation', coalesce((
      select jsonb_agg(jsonb_build_object(
        'athlete_no', r.athlete_no, 'run_time', r.run_time, 'status', r.status,
        'position_capture_id', r.position_capture_id,
        'time_capture_id', r.time_capture_id
      ) order by r.row_no)
      from public.reconciliation_row r
      where r.league_id = target_league_id and r.run_heat = target_run_heat
    ), '[]'::jsonb),
    'run_results', coalesce((
      select jsonb_agg(jsonb_build_object(
        'athlete_no', rr.athlete_no, 'run_time', rr.run_time, 'status', rr.status
      ) order by rr.athlete_no)
      from public.run_result rr
      where rr.league_id = target_league_id and rr.run_heat = target_run_heat
    ), '[]'::jsonb)
  );
$$;

-- Saves a heat's Reconciliation (#69, ADR 0006). `reconciliation` is the
-- table in order, one object per row: athlete_no, run_time, status,
-- position_capture_id and time_capture_id. `late_entries` are the Late
-- entries the Official confirmed for this save (#90), one object each:
-- athlete_no, and the age_category_code and age_category_gender of the Age
-- category chosen.
-- One transaction adds them to the Start list, stores the rows as the heat's
-- record, replaces its Run results, closes the heat (ADR 0001) and audits the
-- Reconciliation and Run results before and after, or changes nothing. Returns
-- when the heat closed.
create function public.save_reconciliation(
  target_league_id integer,
  target_run_heat integer,
  reconciliation jsonb,
  late_entries jsonb default '[]'::jsonb
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor text := coalesce((select auth.jwt() ->> 'email'), 'unknown');
  closed timestamptz := now();
  before_state jsonb;
  duplicate integer;
  target_association_id integer;
  late record;
  stored record;
  entered_heat integer;
begin
  if not private.has_league_role(target_league_id, 'official') then
    raise exception 'Only an Official of the League can save a Reconciliation'
      using errcode = '42501';
  end if;
  -- A Closed heat's results are published: changing them means reopening
  -- the heat with a reason first.
  if private.heat_is_closed(target_league_id, target_run_heat) then
    raise exception 'Heat % is closed. Reopen it to change its Reconciliation.', target_run_heat
      using errcode = '42501';
  end if;
  if jsonb_array_length(reconciliation) = 0 then
    raise exception 'A Reconciliation needs at least one row'
      using errcode = '22023';
  end if;
  select (r ->> 'athlete_no')::integer into duplicate
  from jsonb_array_elements(reconciliation) r
  where r ->> 'athlete_no' is not null
  group by 1
  having count(*) > 1
  limit 1;
  if duplicate is not null then
    raise exception '#% is on more than one row', duplicate
      using errcode = '23505';
  end if;

  -- The Late entry rules (Late entry, GLOSSARY.md). The refusals for the other
  -- gender and for another heat are worded as in lib/leagues/late-entry.ts.
  -- In Athlete number order, so two saves that share athletes can't deadlock.
  select l.association_id into target_association_id
  from public.league l where l.id = target_league_id;
  for late in
    select (e ->> 'athlete_no')::integer as athlete_no,
      e ->> 'age_category_code' as age_category_code,
      e ->> 'age_category_gender' as age_category_gender
    from jsonb_array_elements(late_entries) e
    order by 1
  loop
    select e.run_heat into entered_heat from public.entry e
    where e.league_id = target_league_id and e.athlete_no = late.athlete_no;
    if not found then
      if target_run_heat < 1 then
        raise exception 'Run heat must be a positive whole number.'
          using errcode = '22023';
      end if;
      select a.full_name, a.gender::text as gender into stored
      from public.athlete a
      where a.association_id = target_association_id
        and a.athlete_no = late.athlete_no;
      if not found then
        raise exception '#% is not an athlete of the Association.', late.athlete_no
          using errcode = '22023';
      end if;
      if late.age_category_code is null or late.age_category_gender is null then
        raise exception 'Choose an age category for #%.', late.athlete_no
          using errcode = '22023';
      end if;
      if late.age_category_gender <> stored.gender then
        raise exception '% is stored as %. Choose a matching age category.',
          stored.full_name,
          case stored.gender when 'F' then 'female' else 'male' end
          using errcode = '22023';
      end if;

      -- Someone else may be adding them at this moment: this waits for them,
      -- and the heat they got is read back below.
      insert into public.entry (league_id, athlete_no, run_heat, age_category_code)
      values (target_league_id, late.athlete_no, target_run_heat, late.age_category_code)
      on conflict (league_id, athlete_no) do nothing;
      select e.run_heat into entered_heat from public.entry e
      where e.league_id = target_league_id and e.athlete_no = late.athlete_no;
    end if;
    if entered_heat <> target_run_heat then
      raise exception '#% is already on the Start list in heat %', late.athlete_no, entered_heat
        using errcode = '23505';
    end if;
  end loop;

  before_state := private.reconciliation_state(target_league_id, target_run_heat);

  delete from public.reconciliation_row
  where league_id = target_league_id and run_heat = target_run_heat;
  insert into public.reconciliation_row (
    league_id, run_heat, row_no, athlete_no, run_time, status,
    position_capture_id, time_capture_id
  )
  select target_league_id, target_run_heat, r.row_no::integer,
    (r.value ->> 'athlete_no')::integer, r.value ->> 'run_time',
    coalesce(r.value ->> 'status', 'ok'),
    r.value ->> 'position_capture_id', r.value ->> 'time_capture_id'
  from jsonb_array_elements(reconciliation) with ordinality as r (value, row_no);

  -- A heat's Run results are exactly the athletes on its Reconciliation:
  -- an athlete changed or removed from a row loses their result.
  delete from public.run_result rr
  where rr.league_id = target_league_id and rr.run_heat = target_run_heat
    and not exists (
      select 1 from public.reconciliation_row r
      where r.league_id = target_league_id and r.run_heat = target_run_heat
        and r.athlete_no = rr.athlete_no
    );
  insert into public.run_result (
    league_id, athlete_no, run_heat, run_time, status, source,
    overridden_by, override_reason
  )
  select league_id, athlete_no, run_heat,
    case when status = 'ok' then run_time end, status, 'manual',
    actor, 'reconciliation save'
  from public.reconciliation_row
  where league_id = target_league_id and run_heat = target_run_heat
    and athlete_no is not null
  on conflict (league_id, athlete_no, run_heat) do update set
    run_time = excluded.run_time,
    status = excluded.status,
    source = excluded.source,
    overridden_by = excluded.overridden_by,
    override_reason = excluded.override_reason;

  insert into public.league_race (league_id, run_heat, closed_at, closed_by)
  values (target_league_id, target_run_heat, closed, actor)
  on conflict (league_id, run_heat) do update set
    closed_at = excluded.closed_at,
    closed_by = excluded.closed_by;

  insert into public.audit_log (league_id, actor, entity, action, before, after, reason)
  values (
    target_league_id, actor, 'reconciliation', 'reconcile-save',
    before_state,
    private.reconciliation_state(target_league_id, target_run_heat),
    format('Reconciled run heat %s', target_run_heat)
  ), (
    target_league_id, actor, 'league_race', 'close',
    null,
    jsonb_build_object('league_id', target_league_id, 'run_heat', target_run_heat,
      'closed_at', closed, 'closed_by', actor),
    format('Closed run heat %s', target_run_heat)
  );

  return closed;
end;
$$;

revoke execute on function public.save_reconciliation(integer, integer, jsonb, jsonb) from public, anon;
grant execute on function public.save_reconciliation(integer, integer, jsonb, jsonb) to authenticated;

-- Reopens a Closed heat (#84, ADR 0001). One transaction clears the close and
-- audits the reason with the close it undid, so a heat is never open without
-- its reason on record. A heat that is already open is left alone, with no
-- audit entry.
create function public.reopen_heat(
  target_league_id integer,
  target_run_heat integer,
  reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor text := coalesce((select auth.jwt() ->> 'email'), 'unknown');
  earlier_close record;
begin
  if not private.has_league_role(target_league_id, 'official') then
    raise exception 'Only an Official of the League can reopen a heat'
      using errcode = '42501';
  end if;
  -- \S matches anything but white space.
  if reason is null or reason !~ '\S' then
    raise exception 'Give a reason for reopening the heat'
      using errcode = '22023';
  end if;

  -- Locked, so two Officials reopening at once write one audit entry.
  select r.closed_at, r.closed_by into earlier_close
  from public.league_race r
  where r.league_id = target_league_id and r.run_heat = target_run_heat
    and r.closed_at is not null
  for update;
  if not found then
    return;
  end if;

  update public.league_race
  set closed_at = null, closed_by = null
  where league_id = target_league_id and run_heat = target_run_heat;

  insert into public.audit_log (league_id, actor, entity, action, before, after, reason)
  values (
    target_league_id, actor, 'league_race', 'reopen',
    jsonb_build_object('league_id', target_league_id, 'run_heat', target_run_heat,
      'closed_at', earlier_close.closed_at, 'closed_by', earlier_close.closed_by),
    jsonb_build_object('league_id', target_league_id, 'run_heat', target_run_heat,
      'closed_at', null, 'closed_by', null),
    reason
  );
end;
$$;

revoke execute on function public.reopen_heat(integer, integer, text) from public, anon;
grant execute on function public.reopen_heat(integer, integer, text) to authenticated;
