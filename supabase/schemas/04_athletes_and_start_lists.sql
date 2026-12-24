-- Athletes and the Start lists they are entered on. The comment on
-- set_association_from_league lists the rows that name an athlete.

create type gender as enum ('M', 'F');

-- Athletes belong to an Association (ADR 0002): two Associations can use
-- the same Athlete number for different people.
create table athlete (
  -- The permanent internal number that results point at (#62), so that an
  -- Athlete number can change later. The database gives it out and no screen
  -- shows it.
  id integer not null generated always as identity unique,
  association_id integer not null references association (id),
  athlete_no integer not null,
  first_name text not null,
  -- Empty for an athlete known by one name.
  last_name text not null,
  -- Trimmed for when one of the two is empty.
  full_name text not null generated always as (trim(first_name || ' ' || last_name)) stored,
  gender gender not null,
  birth_year integer,
  primary key (association_id, athlete_no),
  -- What the rows that name an athlete point at (see set_athlete_id below), so
  -- their internal number, Athlete number and Association always agree.
  unique (id, association_id, athlete_no)
);

comment on column athlete.birth_year is
  'Estimated, not exact: the year ages were taken minus the age given, so the age at the end of a season year may be a year out (ADR 0007).';

alter table athlete enable row level security;
grant select, delete on athlete to authenticated;

-- Splits a Full name into a first and a last name, by the rule under "Full
-- name" in GLOSSARY.md. It split the names stored before #61. Its TypeScript
-- copy is splitFullName in lib/import/full-name.ts: change and test both
-- together. The spaces listed are the ones JavaScript's \s means; Postgres' own
-- \s leaves out some of them, such as a non-breaking one.
create function private.split_full_name(
  full_name text,
  out first_name text,
  out last_name text
)
language sql
immutable
set search_path = ''
as $$
  select
    array_to_string(words[:last_name_at - 1], ' '),
    array_to_string(words[last_name_at:], ' ')
  from (
    select array_remove(
      regexp_split_to_array(
        full_name,
        '[ \t\n\v\f\r\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+'
      ),
      ''
    ) as words
  ) as split
  cross join lateral (
    select coalesce(
      min(i) filter (
        where i > 1
          and lower(words[i]) in ('van', 'von', 'de', 'du', 'da', 'dos', 'le', 'la', 'janse', 'jansen')
      ),
      greatest(cardinality(words), 2)
    ) as last_name_at
    from generate_subscripts(words, 1) as i
  ) as found;
$$;

revoke execute on function private.split_full_name(text) from public;

-- The same rows also hold the athlete's internal number (#62), found from that
-- Association and the Athlete number, never taken from the writer. A Skip has
-- neither number. An Athlete number the Association doesn't use gets 0, which
-- no athlete has, so the foreign key refuses the row. It isn't refused here,
-- because this runs before RLS: someone outside the League would get a
-- different error for a number in use than for one that isn't. security definer
-- because a removed Placer's phone can still sync a scan when they can no
-- longer read athletes.
create function private.set_athlete_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.athlete_id := case when new.athlete_no is not null then coalesce(
    (
      select a.id from public.athlete a
      where a.association_id = new.association_id and a.athlete_no = new.athlete_no
    ),
    0
  ) end;
  return new;
end;
$$;

-- age_category_code is intentionally not an FK to points_table: that table's key
-- includes effective_from/gender, which entry doesn't carry. Validated at
-- import time instead.
create table entry (
  league_id integer not null references league (id),
  association_id integer not null default 0,
  athlete_no integer not null,
  athlete_id integer not null default 0,
  run_heat integer not null,
  -- A Late entry's swim slot can stay unknown, but never half known.
  swim_heat integer,
  swim_lane integer,
  age_category_code text not null,
  primary key (league_id, athlete_no),
  constraint entry_swim_slot_check check ((swim_heat is null) = (swim_lane is null)),
  constraint entry_athlete_fkey foreign key (athlete_id, association_id, athlete_no)
    references athlete (id, association_id, athlete_no)
);

alter table entry enable row level security;
grant select, insert, update, delete on entry to authenticated;

create trigger entry_set_association
  before insert or update on entry
  for each row execute function private.set_association_from_league();

-- Triggers run in order of their names, so this one after the one above, whose
-- Association it needs. The same goes for the other three tables.
create trigger entry_set_athlete_id
  before insert or update on entry
  for each row execute function private.set_athlete_id();

create index entry_athlete_idx on entry (athlete_id);

create index entry_run_heat_idx on entry (league_id, run_heat);
create index entry_swim_heat_lane_idx on entry (league_id, swim_heat, swim_lane);

create policy "Team members can read their associations' athletes"
  on athlete for select
  to authenticated
  using (private.has_association_role(association_id));

create policy "Officials can add athletes"
  on athlete for insert
  to authenticated
  with check (private.has_association_role(association_id, 'official'));

create policy "Admins can update athletes"
  on athlete for update
  to authenticated
  using (private.is_association_member(association_id, as_admin => true))
  with check (private.is_association_member(association_id, as_admin => true));

create policy "Admins can delete athletes"
  on athlete for delete
  to authenticated
  using (private.is_association_member(association_id, as_admin => true));

-- public.correct_athlete_age, public.save_athlete_ages and
-- public.set_late_entry_age are the only ways anyone signed in can write
-- birth_year, so every change has an audit row.
revoke insert, update on athlete from anon, authenticated;
grant insert (association_id, athlete_no, first_name, last_name, gender) on athlete to authenticated;
grant update (association_id, athlete_no, first_name, last_name, gender) on athlete to authenticated;

create policy "Team members can read their leagues' entries"
  on entry for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Officials can add entries"
  on entry for insert
  to authenticated
  with check (private.has_league_role(league_id, 'official'));

create policy "Officials can update entries"
  on entry for update
  to authenticated
  using (private.has_league_role(league_id, 'official'))
  with check (private.has_league_role(league_id, 'official'));

create policy "Officials can delete entries"
  on entry for delete
  to authenticated
  using (private.has_league_role(league_id, 'official'));

-- Each of these athletes' age category from their latest entry in the
-- Association: the League with the latest date, the newest League winning a
-- tie. A Late entry pre-fills its age category from it (#65). An Official may not
-- be on the team of the League that entry is in, so this is security definer
-- and, like reading the athletes themselves, needs a Role in the Association.
create function public.latest_age_categories(target_association_id integer, athlete_nos integer[])
returns table (athlete_no integer, age_category_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (e.athlete_no) e.athlete_no, e.age_category_code
  from public.entry e
  join public.league l on l.id = e.league_id
  where e.association_id = target_association_id
    and e.athlete_no = any (athlete_nos)
    and private.has_association_role(target_association_id)
  order by e.athlete_no, l.league_date desc, l.id desc;
$$;

revoke execute on function public.latest_age_categories(integer, integer[]) from public, anon;
grant execute on function public.latest_age_categories(integer, integer[]) to authenticated;

-- An Official corrects one athlete's age (#81).
-- Stores the age as the current year minus the age, like the estimate from an
-- age file (ADR 0007). Returns the Leagues the athlete is entered in, whose
-- cached results need refreshing. Their ids, not their slugs: an Official may
-- not be on those Leagues, and a Protected League's slug is its secret.
create function public.correct_athlete_age(target_association_id integer, target_athlete_no integer, age integer)
returns integer[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous integer;
  corrected integer;
begin
  if not private.has_association_role(target_association_id, 'official') then
    raise exception 'Only an Official of the Association can correct an age'
      using errcode = '42501';
  end if;
  if age is null or age not between 5 and 100 then
    raise exception 'Age must be between 5 and 100.' using errcode = '22023';
  end if;

  select a.birth_year into previous
  from public.athlete a
  where a.association_id = target_association_id and a.athlete_no = target_athlete_no
  for update;
  if not found then
    raise exception 'Athlete % is not an athlete of this association', target_athlete_no
      using errcode = '22023';
  end if;

  corrected := extract(year from now() at time zone 'Africa/Johannesburg')::integer - age;

  update public.athlete
  set birth_year = corrected
  where association_id = target_association_id and athlete_no = target_athlete_no;

  insert into public.audit_log (association_id, actor, entity, action, before, after)
  values (
    target_association_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'athlete',
    'athlete.age-corrected',
    jsonb_build_object('athlete_no', target_athlete_no, 'birth_year', previous),
    jsonb_build_object('athlete_no', target_athlete_no, 'birth_year', corrected, 'age', age)
  );

  return array(
    select e.league_id from public.entry e
    where e.association_id = target_association_id and e.athlete_no = target_athlete_no
    order by e.league_id
  );
end;
$$;

revoke execute on function public.correct_athlete_age(integer, integer, integer) from public, anon;
grant execute on function public.correct_athlete_age(integer, integer, integer) to authenticated;

-- Uploading the age file (#82). An Admin saves birth years for the athletes the
-- file names, matched by athlete number. Nothing else on the athlete changes,
-- an unknown number is left out rather than created, and the one audit row
-- holds counts: no athlete's details.
create function public.save_athlete_ages(target_association_id integer, year_taken integer, ages jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated integer;
  submitted integer := jsonb_array_length(ages);
begin
  if not private.is_association_member(target_association_id, as_admin => true) then
    raise exception 'Only an Admin of the Association can upload ages'
      using errcode = '42501';
  end if;
  if year_taken > extract(year from now()) then
    raise exception 'The year the ages were taken can''t be in the future'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(ages) as a (athlete_no integer, birth_year integer)
    where a.birth_year is null or year_taken - a.birth_year not between 5 and 100
  ) then
    raise exception 'An age must be between 5 and 100' using errcode = '22023';
  end if;

  update public.athlete t
  set birth_year = a.birth_year
  from jsonb_to_recordset(ages) as a (athlete_no integer, birth_year integer)
  where t.association_id = target_association_id and t.athlete_no = a.athlete_no;
  get diagnostics updated = row_count;

  insert into public.audit_log (association_id, actor, entity, action, after)
  values (
    target_association_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'athlete',
    'athlete.ages-uploaded',
    jsonb_build_object(
      'year_taken', year_taken,
      'rows', submitted,
      'updated', updated,
      'unknown', submitted - updated
    )
  );

  return updated;
end;
$$;

revoke execute on function public.save_athlete_ages(integer, integer, jsonb) from public, anon;
grant execute on function public.save_athlete_ages(integer, integer, jsonb) to authenticated;

-- A Late entry's age (#83). An Official of the League gives an athlete on its
-- Start list an age, stored as the year of the League date minus it. It fills
-- in an empty birth year and never overwrites one, so a quick race-day entry
-- can't damage stored data.
--
-- Returns the Leagues the athlete is entered in, whose cached results need
-- refreshing, or none when the birth year was left alone. Their ids, not their
-- slugs: an Official may not be on those Leagues, and a Protected League's slug
-- is its secret.
create function public.set_late_entry_age(target_league_id integer, target_athlete_no integer, age integer)
returns integer[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_association_id integer;
  league_year integer;
  estimated integer;
begin
  if not private.has_league_role(target_league_id, 'official') then
    raise exception 'Only an Official of this League can give a Late entry''s age'
      using errcode = '42501';
  end if;
  if age is null or age not between 5 and 100 then
    raise exception 'Age must be between 5 and 100.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.entry e
    where e.league_id = target_league_id and e.athlete_no = target_athlete_no
  ) then
    raise exception '#% is not on the Start list', target_athlete_no
      using errcode = '22023';
  end if;

  select l.association_id, extract(year from l.league_date)::integer
  into target_association_id, league_year
  from public.league l
  where l.id = target_league_id;

  estimated := league_year - age;

  update public.athlete a
  set birth_year = estimated
  where a.association_id = target_association_id
    and a.athlete_no = target_athlete_no
    and a.birth_year is null;
  if not found then
    return '{}';
  end if;

  insert into public.audit_log (association_id, actor, entity, action, before, after)
  values (
    target_association_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'athlete',
    'athlete.late-entry-age-set',
    jsonb_build_object('athlete_no', target_athlete_no, 'birth_year', null),
    jsonb_build_object(
      'athlete_no', target_athlete_no,
      'birth_year', estimated,
      'age', age,
      'league_id', target_league_id
    )
  );

  return array(
    select e.league_id from public.entry e
    where e.association_id = target_association_id and e.athlete_no = target_athlete_no
    order by e.league_id
  );
end;
$$;

revoke execute on function public.set_late_entry_age(integer, integer, integer) from public, anon;
grant execute on function public.set_late_entry_age(integer, integer, integer) to authenticated;
