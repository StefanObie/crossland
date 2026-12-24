-- Check-ins for run heats and swim heats.

-- Call room check-ins (#41): a flag saying an athlete has reported to the
-- Call room, not a Capture. One row per (League, athlete number): the heat
-- they were checked in at, when, and by whom. Checking in at another heat
-- updates the row; undoing deletes it. The key is the entry's, so an
-- athlete has to be entered in the League.
create table call_room_check_in (
  league_id integer not null,
  athlete_no integer not null,
  run_heat integer not null,
  checked_in_at timestamptz not null default now(),
  checked_in_by uuid,
  primary key (league_id, athlete_no),
  foreign key (league_id, athlete_no) references entry (league_id, athlete_no)
    on delete cascade
);

alter table call_room_check_in enable row level security;
grant select, insert, update, delete on call_room_check_in to authenticated;

-- The time and the Member are the database's, whatever the phone sent.
create function private.stamp_check_in()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.checked_in_at := now();
  new.checked_in_by := (select auth.uid());
  return new;
end;
$$;

create trigger call_room_check_in_stamp
  before insert or update on call_room_check_in
  for each row execute function private.stamp_check_in();

create policy "Team members can read their leagues' check-ins"
  on call_room_check_in for select
  to authenticated
  using (private.has_league_role(league_id));

-- A Closed heat is read-only, including moving an athlete away from it.
create policy "Callers can check in athletes to open heats"
  on call_room_check_in for insert
  to authenticated
  with check (
    private.has_league_role(league_id, 'caller')
    and not private.heat_is_closed(league_id, run_heat)
  );

create policy "Callers can move check-ins between open heats"
  on call_room_check_in for update
  to authenticated
  using (
    private.has_league_role(league_id, 'caller')
    and not private.heat_is_closed(league_id, run_heat)
  )
  with check (
    private.has_league_role(league_id, 'caller')
    and not private.heat_is_closed(league_id, run_heat)
  );

create policy "Callers can undo check-ins on open heats"
  on call_room_check_in for delete
  to authenticated
  using (
    private.has_league_role(league_id, 'caller')
    and not private.heat_is_closed(league_id, run_heat)
  );

-- The Call room is often where a missing athlete is found (#68). A Caller
-- can't write entries, so this is the one way they add one: an athlete of
-- the Association who isn't on the League's Start list becomes a Late entry
-- in the open heat being called, with no swim slot and the age category of
-- their latest entry, and is checked in there. It never creates an athlete
-- or changes or moves an existing entry.
create function public.check_in_late_entry(
  target_league_id integer,
  target_athlete_no integer,
  target_run_heat integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_association_id integer;
  age_category text;
  entered_heat integer;
begin
  if not private.has_league_role(target_league_id, 'caller') then
    raise exception 'Only a Caller of this league can add a Late entry on check-in'
      using errcode = '42501';
  end if;
  if private.heat_is_closed(target_league_id, target_run_heat) then
    raise exception 'Heat % is closed', target_run_heat using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.entry
    where league_id = target_league_id and run_heat = target_run_heat
  ) then
    raise exception 'Heat % has no one on the Start list', target_run_heat
      using errcode = '22023';
  end if;

  select association_id into target_association_id
  from public.league where id = target_league_id;
  if not exists (
    select 1 from public.athlete
    where association_id = target_association_id and athlete_no = target_athlete_no
  ) then
    raise exception 'Athlete % is not an athlete of this association', target_athlete_no
      using errcode = '22023';
  end if;

  select run_heat into entered_heat
  from public.entry
  where league_id = target_league_id and athlete_no = target_athlete_no;
  if entered_heat is not null then
    raise exception '#% is already on the Start list in heat %', target_athlete_no, entered_heat
      using errcode = '23505';
  end if;

  select g.age_category_code into age_category
  from public.latest_age_categories(target_association_id, array[target_athlete_no]) g;
  if age_category is null then
    raise exception '#% has no earlier entry to take an age category from. Ask an Official to add them.', target_athlete_no
      using errcode = '22023';
  end if;

  insert into public.entry (league_id, athlete_no, run_heat, age_category_code)
  values (target_league_id, target_athlete_no, target_run_heat, age_category);

  insert into public.call_room_check_in (league_id, athlete_no, run_heat)
  values (target_league_id, target_athlete_no, target_run_heat);
end;
$$;

revoke execute on function public.check_in_late_entry(integer, integer, integer) from public, anon;
grant execute on function public.check_in_late_entry(integer, integer, integer) to authenticated;

-- Swim call room check-ins: a flag saying an athlete has reported to the
-- Call room for a swim heat. Information only: nothing reads it to set or
-- refuse a swim result, and swim heats are never Closed, so it stays
-- editable all day. One row per (League, athlete number), kept apart from
-- the run check-in so an athlete can be checked in to both. The key is the
-- entry's, so an athlete has to be entered in the League; the swim heat
-- need not match their swim slot.
create table swim_call_room_check_in (
  league_id integer not null,
  athlete_no integer not null,
  swim_heat integer not null check (swim_heat > 0),
  checked_in_at timestamptz not null default now(),
  checked_in_by uuid,
  primary key (league_id, athlete_no),
  foreign key (league_id, athlete_no) references entry (league_id, athlete_no)
    on delete cascade
);

alter table swim_call_room_check_in enable row level security;
grant select, insert, update, delete on swim_call_room_check_in to authenticated;

create trigger swim_call_room_check_in_stamp
  before insert or update on swim_call_room_check_in
  for each row execute function private.stamp_check_in();

create policy "Team members can read their leagues' swim check-ins"
  on swim_call_room_check_in for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Callers can check in athletes to swim heats"
  on swim_call_room_check_in for insert
  to authenticated
  with check (private.has_league_role(league_id, 'caller'));

create policy "Callers can move swim check-ins between swim heats"
  on swim_call_room_check_in for update
  to authenticated
  using (private.has_league_role(league_id, 'caller'))
  with check (private.has_league_role(league_id, 'caller'));

create policy "Callers can undo swim check-ins"
  on swim_call_room_check_in for delete
  to authenticated
  using (private.has_league_role(league_id, 'caller'));

-- Callers see each other's check-ins live.
alter publication supabase_realtime add table call_room_check_in;
alter publication supabase_realtime add table swim_call_room_check_in;
