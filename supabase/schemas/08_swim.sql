-- Swim results, the folders they are fetched from, and the Pool length.

-- Swim results. Unlike run_result, there is no capture
-- stream to reconcile: the Time Drops export arrives complete, is parsed
-- and reviewed client-side, and lands here in one confirmed write.
--
-- Key is (league_id, athlete_no) — biathlon is one run and one swim, so a
-- second event for the same athlete is a conflict an operator resolves at
-- import time, never a silent second row. event_no/heat/lane are retained
-- as source metadata (and for the (swim_heat, swim_lane) resolution key),
-- not as identity.
create table swim_result (
  league_id integer not null references league (id),
  association_id integer not null default 0,
  athlete_no integer not null,
  athlete_id integer not null default 0,
  event_no integer not null,
  heat integer not null,
  lane integer not null,
  distance_m integer,
  swim_time text check (swim_time ~ '^\d{2}:\d{2}\.\d{2}$'),
  -- Generated, not client-supplied, for the same reason as run_time_cs:
  -- a hand-maintained duplicate of swim_time can drift out of sync with it.
  swim_time_cs integer generated always as (
    case when swim_time is null then null else
      substring(swim_time from 1 for 2)::int * 6000
      + substring(swim_time from 4 for 2)::int * 100
      + substring(swim_time from 7 for 2)::int
    end
  ) stored,
  -- Heat placing from the source file, null when the file recorded 0.
  -- Source metadata only: heats are not seeded by ability, so this is
  -- lane order within one heat and never a standing.
  place integer,
  status text not null default 'ok', -- ok | dns | dnf | dq
  source text not null,              -- import | manual
  overridden_by text,
  override_reason text,
  -- Verbatim source line, kept so an operator reviewing a flagged row can
  -- see exactly what the file said.
  source_line text,
  -- Set for rows the parser could not fully trust: a revised block, or
  -- backup columns disagreeing with the official TIME column.
  needs_review boolean not null default false,
  primary key (league_id, athlete_no),
  constraint swim_result_athlete_fkey foreign key (athlete_id, association_id, athlete_no)
    references athlete (id, association_id, athlete_no)
);

alter table swim_result enable row level security;
grant select, insert, update, delete on swim_result to authenticated;

create trigger swim_result_set_association
  before insert or update on swim_result
  for each row execute function private.set_association_from_league();

create trigger swim_result_set_athlete_id
  before insert or update on swim_result
  for each row execute function private.set_athlete_id();

create index swim_result_athlete_idx on swim_result (athlete_id);

create index swim_result_heat_lane_idx on swim_result (league_id, heat, lane);

create policy "Officials can manage their leagues' swim results"
  on swim_result for all
  to authenticated
  using (private.has_league_role(league_id, 'official'))
  with check (private.has_league_role(league_id, 'official'));

-- An Association's Swim folder (#71): the Google Drive folder it shares
-- with the app's service account, holding one League folder per League.
-- One service account reads every Association's folder (ADR 0005), so no
-- two Associations may register the same one.
create table swim_folder (
  association_id integer primary key references association (id) on delete cascade,
  drive_folder_id text not null unique check (drive_folder_id ~ '^[A-Za-z0-9_-]+$')
);

alter table swim_folder enable row level security;
grant select, insert, update, delete on swim_folder to authenticated;

-- Read by those who fetch from it, not every Member: the link is all that
-- ties the folder to the Association (ADR 0005).
create policy "Officials can read their association's swim folder"
  on swim_folder for select
  to authenticated
  using (private.has_association_role(association_id, 'official'));

create policy "Admins can set their association's swim folder"
  on swim_folder for insert
  to authenticated
  with check (private.is_association_member(association_id, as_admin => true));

create policy "Admins can change their association's swim folder"
  on swim_folder for update
  to authenticated
  using (private.is_association_member(association_id, as_admin => true))
  with check (private.is_association_member(association_id, as_admin => true));

create policy "Admins can remove their association's swim folder"
  on swim_folder for delete
  to authenticated
  using (private.is_association_member(association_id, as_admin => true));

-- A League's League folder (#71), remembered by id once found by name or
-- picked by an Official, so renaming the folder later doesn't lose it. The
-- app checks it sits in the Swim folder before reading it.
create table league_folder (
  league_id integer primary key references league (id) on delete cascade,
  drive_folder_id text not null check (drive_folder_id ~ '^[A-Za-z0-9_-]+$')
);

alter table league_folder enable row level security;

-- Granted explicitly: a project that doesn't automatically expose new tables
-- gives no default privileges (#94).
grant select, insert, update, delete on league_folder to authenticated;

create policy "Officials can manage their leagues' league folder"
  on league_folder for all
  to authenticated
  using (private.has_league_role(league_id, 'official'))
  with check (private.has_league_role(league_id, 'official'));

-- Sets the Pool length a League's swim session was held in (#70). An Official
-- of the League sets it while importing swim times, but RLS only lets an
-- Admin update a League, so this is security definer and checks the Role
-- itself. A change rescores the League's swim points, so it is audited.
create function public.set_pool_length(target_league_id integer, length_m integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous integer;
begin
  if not private.has_league_role(target_league_id, 'official') then
    raise exception 'Only an Official of the League can change its Pool length'
      using errcode = '42501';
  end if;

  select pool_length_m into previous
  from public.league
  where id = target_league_id
  for update;
  if previous = length_m then
    return;
  end if;

  update public.league
  set pool_length_m = length_m
  where id = target_league_id;

  insert into public.audit_log (league_id, actor, entity, action, before, after)
  values (
    target_league_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'league',
    'league.pool-length-changed',
    jsonb_build_object('pool_length_m', previous),
    jsonb_build_object('pool_length_m', length_m)
  );
end;
$$;

revoke execute on function public.set_pool_length(integer, integer) from public, anon;
grant execute on function public.set_pool_length(integer, integer) to authenticated;
