-- The whole database schema. GLOSSARY.md defines its terms.

-- Holds security definer helpers and trigger functions. Not in the API's
-- exposed schemas, so nothing here is callable as an RPC.
create schema private;

grant usage on schema private to authenticated;

-- Every grant is written out here. Supabase gives anon, authenticated and
-- service_role some privileges on every new table by default, truncate among
-- them, and RLS does not cover truncate. These lines turn that off.
-- scripts/check-grants.mjs checks that each command a policy allows is granted.
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;

create type gender as enum ('M', 'F');

create type sport as enum ('biathlon', 'cross_country');

create type league_visibility as enum ('public', 'protected', 'private');

-- Associations (#10, #29). Its Organizations host its Leagues; its
-- Members are users, and the Admin flag lives on the membership rather than being a
-- per-League Role. Signing up creates an Association (see
-- create_association below); inviting Members comes in a later ticket.
--
-- No default for sport, so nothing can make an Association without choosing
-- one. The browser has no update grant here, so the Sport never changes.
create table association (
  id integer primary key generated always as identity,
  name text not null check (name <> ''),
  sport sport not null,
  -- Who ticked that they are responsible for the athletes' personal
  -- information, and when (#94). Both are empty for an Association from before
  -- that was asked. Like author_id, no foreign key, so the record outlives the
  -- user's account.
  responsibility_accepted_by uuid,
  responsibility_accepted_at timestamptz,
  constraint association_responsibility_check
    check ((responsibility_accepted_by is null) = (responsibility_accepted_at is null))
);

alter table association enable row level security;
grant select on association to authenticated;

create table association_member (
  association_id integer not null references association (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  is_admin boolean not null default false,
  primary key (association_id, user_id)
);

alter table association_member enable row level security;
grant select on association_member to authenticated;

create index association_member_user_idx on association_member (user_id);

-- Organizations (#63). An Organization hosts Leagues and belongs to one
-- Association. For now every Association has exactly one, made along with it
-- (association_create_organization below), and nobody can add, change or
-- remove one from the browser. Roles are still held on the Association, so an
-- Organization decides nothing about access.
create table organization (
  id integer primary key generated always as identity,
  association_id integer not null references association (id) on delete cascade,
  name text not null check (name <> ''),
  unique (association_id, name),
  -- What a League's foreign key points at, so the two Associations agree.
  unique (id, association_id)
);

alter table organization enable row level security;
grant select on organization to authenticated;

-- A trigger rather than a step in create_association, so that no way of
-- creating an Association can leave it without an Organization.
create function private.create_organization_for_association()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.organization (association_id, name)
  values (new.id, new.name);
  return null;
end;
$$;

create trigger association_create_organization
  after insert on association
  for each row execute function private.create_organization_for_association();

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

-- A League's Association and Organization are fixed once it's created (see
-- league_association_is_fixed and league_organization_is_fixed below). It
-- keeps its Association next to its Organization because every access rule
-- reads it. The foreign key on both columns makes sure they agree.
create table league (
  id integer primary key generated always as identity,
  name text not null,
  league_date date not null,
  season integer not null,
  association_id integer not null references association (id),
  visibility league_visibility not null default 'public',
  results_slug text,
  -- The pool its swim session is held in, which decides the Short course
  -- adjustment (#70).
  pool_length_m integer not null default 25 check (pool_length_m in (25, 50)),
  -- The default of 0 is never stored, it only lets writers leave the column
  -- out (see league_choose_organization below).
  organization_id integer not null default 0,
  constraint league_organization_fkey foreign key (organization_id, association_id)
    references organization (id, association_id)
);

alter table league enable row level security;
grant select, insert, update, delete on league to authenticated;

create index league_association_idx on league (association_id);
create index league_organization_idx on league (organization_id);

create function private.league_association_is_fixed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.association_id is distinct from old.association_id then
    raise exception 'A league''s association cannot be changed';
  end if;
  return new;
end;
$$;

create trigger league_association_is_fixed
  before update on league
  for each row execute function private.league_association_is_fixed();

create function private.league_organization_is_fixed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'A league''s organization cannot be changed';
  end if;
  return new;
end;
$$;

create trigger league_organization_is_fixed
  before update on league
  for each row execute function private.league_organization_is_fixed();

-- A League created without naming its Organization gets the Association's
-- only one, and is refused when there are more. It counts the Organizations
-- the writer can read, so it says nothing about another Association's: there
-- the writer sees none, and RLS refuses the League itself.
create function private.choose_league_organization()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  organization_ids integer[];
begin
  if coalesce(new.organization_id, 0) = 0 then
    select array_agg(o.id) into organization_ids
    from public.organization o
    where o.association_id = new.association_id;
    if cardinality(organization_ids) > 1 then
      raise exception 'This association has more than one organization. Say which one hosts the league.'
        using errcode = '22023';
    end if;
    new.organization_id := coalesce(organization_ids[1], 0);
  end if;
  return new;
end;
$$;

-- Triggers on one table run in order of their names, and
-- league_default_results_slug needs the Organization, so this name has to
-- sort before that one.
create trigger league_choose_organization
  before insert on league
  for each row execute function private.choose_league_organization();

-- Rows that name an athlete (entry, position_capture, run_result,
-- swim_result) carry their League's Association, which decides whose athlete
-- their Athlete number means. The Association is always taken
-- from the League, never from the writer: a phone syncing a capture doesn't
-- know its Association, and a mismatched one would point at another
-- Association's athlete. The column's default of 0 is never stored, it only
-- lets writers leave the column out. security definer so the League is
-- found even when RLS hides it, leaving RLS to refuse the write itself.
create function private.set_association_from_league()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select association_id into new.association_id
  from public.league
  where id = new.league_id;
  return new;
end;
$$;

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

-- League teams (#32). A Member has no access to a League unless they're on
-- its team or are an Admin of its Association. Each row is one Role held
-- by one Member; a Member holding several Roles has several rows. Removing
-- a Role ends its row (ended_at) rather than deleting it, so the team's
-- history is kept, and a row once ended stays ended: giving the Role back
-- adds a new row. Admin isn't a team Role — it's association_member.is_admin.
create type league_role as enum ('official', 'timekeeper', 'placer', 'caller');

-- association_id is copied from the League by set_association_from_league
-- (below), and league_team_member_requires_member (below) then only lets the
-- League's own Association's Members on its team. It's a trigger rather
-- than a foreign key because a removed Member's ended entries stay.
create table league_team_member (
  id integer primary key generated always as identity,
  league_id integer not null references league (id),
  association_id integer not null default 0,
  user_id uuid not null,
  role league_role not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  check (ended_at is null or ended_at >= started_at)
);

alter table league_team_member enable row level security;
grant select, insert, update on league_team_member to authenticated;

-- One current entry per (League, Member, Role); ended ones pile up freely.
create unique index league_team_member_current_idx
  on league_team_member (league_id, user_id, role)
  where ended_at is null;

create index league_team_member_user_idx on league_team_member (user_id);

create index league_team_member_member_idx
  on league_team_member (association_id, user_id);

-- Times on a team entry are when the database recorded them, whatever the
-- writer sent, so an entry can't be backdated or start already ended, and
-- once written it can only be ended.
create function private.league_team_member_keeps_history()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.started_at := now();
    new.ended_at := null;
    return new;
  end if;

  if old.ended_at is not null
    or new.league_id is distinct from old.league_id
    or new.user_id is distinct from old.user_id
    or new.role is distinct from old.role
    or new.started_at is distinct from old.started_at
  then
    raise exception 'A league team entry can only be ended';
  end if;
  if new.ended_at is not null then
    new.ended_at := now();
  end if;
  return new;
end;
$$;

create trigger league_team_member_keeps_history
  before insert or update on league_team_member
  for each row execute function private.league_team_member_keeps_history();

create trigger league_team_member_set_association
  before insert or update on league_team_member
  for each row execute function private.set_association_from_league();

-- Default teams (#33). An Association's standard League team, one row per
-- Role held by one Member. A new League's team starts as a copy of it
-- (copy_default_team, below), and after that the two aren't linked, so
-- changing either leaves the other alone. Nothing's access depends on it,
-- so unlike a League team it keeps no history: removing a Role deletes its
-- row.
create table default_team_member (
  association_id integer not null,
  user_id uuid not null,
  role league_role not null,
  primary key (association_id, user_id, role),
  foreign key (association_id, user_id)
    references association_member (association_id, user_id) on delete cascade
);

alter table default_team_member enable row level security;
grant select, insert, delete on default_team_member to authenticated;

create index default_team_member_user_idx on default_team_member (user_id);

-- Access helpers: the one place access is decided, used by every policy.
-- security definer so they can read association_member and
-- league_team_member without tripping their own RLS; they live in
-- `private`, which the API doesn't expose, so they can't be called as RPCs
-- to probe other users' memberships.

-- The Role hierarchy below Admin: Official covers Timekeeper, Placer and
-- Caller.
-- A null `required` means any Role at all. (Admin covering Official is
-- resolved by the helpers below, since it isn't a team Role.)
create function private.role_covers(held league_role, required league_role)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select required is null or held = required or held = 'official';
$$;

-- Whether the current user is a Member of the Association, or with
-- as_admin, an Admin of it.
create function private.is_association_member(target_association_id integer, as_admin boolean default false)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.association_member
    where association_id = target_association_id
      and user_id = (select auth.uid())
      and (is_admin or not as_admin)
  );
$$;

-- Whether the current user holds at least min_role on the League: an
-- Admin of its Association, or on its team with a Role that covers
-- min_role. With no min_role, whether they hold any Role there, which is
-- what it takes to read the League at all. False for a League that
-- doesn't exist.
create function private.has_league_role(
  target_league_id integer,
  min_role league_role default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.league l
    where l.id = target_league_id
      and (
        private.is_association_member(l.association_id, as_admin => true)
        or exists (
          select 1 from public.league_team_member t
          where t.league_id = l.id
            and t.user_id = (select auth.uid())
            and t.ended_at is null
            and private.role_covers(t.role, min_role)
        )
      )
  );
$$;

-- Whether the current user held at least min_role on the League at the
-- instant `at`: holds it now (as has_league_role), or had a team entry
-- covering min_role that had started by `at` and not yet ended. This is
-- what a capture is judged by (#36): a phone that was offline syncs late,
-- so a capture made while its Member held the Role is still accepted after
-- they've been removed from the team, and one made after isn't. `at` is
-- the capture's own time, which the phone reports.
create function private.had_league_role(
  target_league_id integer,
  min_role league_role,
  at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_league_role(target_league_id, min_role)
    or exists (
      select 1 from public.league_team_member t
      where t.league_id = target_league_id
        and t.user_id = (select auth.uid())
        and t.started_at <= at
        and t.ended_at > at
        and private.role_covers(t.role, min_role)
    );
$$;

-- Whether the current user holds at least min_role on any League of the
-- Association (or is its Admin). Athletes belong to the Association
-- rather than one League (ADR 0002), so this is what their rules use.
create function private.has_association_role(
  target_association_id integer,
  min_role league_role default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_association_member(target_association_id, as_admin => true)
    or exists (
      select 1 from public.league_team_member t
      where t.association_id = target_association_id
        and t.user_id = (select auth.uid())
        and t.ended_at is null
        and private.role_covers(t.role, min_role)
    );
$$;

-- An Association's Members with their emails, for its Admins to build
-- League teams from. Emails live in auth.users, which the API can't read,
-- so this is a security definer RPC that returns nothing to anyone but an
-- Admin of the Association.
create function public.association_members(target_association_id integer)
returns table (user_id uuid, email text, is_admin boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, u.email::text, m.is_admin
  from public.association_member m
  join auth.users u on u.id = m.user_id
  where m.association_id = target_association_id
    and private.is_association_member(target_association_id, as_admin => true)
  order by u.email;
$$;

revoke execute on function public.association_members(integer) from public, anon;
grant execute on function public.association_members(integer) to authenticated;

-- Signing up creates an Association (#30): any signed-in user can create
-- one and becomes its only Admin, once they choose its Sport and accept
-- responsibility for its athletes' personal information. Its Organization is made by
-- association_create_organization in the same transaction. There are no
-- insert policies on association or association_member, so this security
-- definer RPC is the only way in, and it only ever adds the caller to the
-- Association it just made.
--
-- What it refuses is the rule. The createAssociation server action repeats it
-- only to say what is missing next to each field.
create function public.create_association(
  association_name text,
  association_sport sport,
  responsibility_accepted boolean
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to create an association' using errcode = '42501';
  end if;
  if coalesce(trim(association_name), '') = '' then
    raise exception 'An association needs a name' using errcode = '22023';
  end if;
  if association_sport is null then
    raise exception 'An association needs a sport' using errcode = '22023';
  end if;
  if responsibility_accepted is not true then
    raise exception 'Accept responsibility for the athletes'' personal information'
      using errcode = '22023';
  end if;

  insert into public.association
    (name, sport, responsibility_accepted_by, responsibility_accepted_at)
  values (trim(association_name), association_sport, (select auth.uid()), now())
  returning id into new_id;

  insert into public.association_member (association_id, user_id, is_admin)
  values (new_id, (select auth.uid()), true);

  return new_id;
end;
$$;

revoke execute on function public.create_association(text, sport, boolean) from public, anon;
grant execute on function public.create_association(text, sport, boolean) to authenticated;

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

create table points_table (
  effective_from date not null,
  gender gender not null,
  age_category_code text not null,
  age_category_label text not null,
  sort_order integer not null,
  age_from integer not null,
  age_to integer not null,
  run_distance_m integer not null,
  run_base_time text not null,
  run_points_per_second numeric not null,
  swim_distance_m integer not null,
  swim_base_time text not null,
  swim_points_per_second numeric not null,
  -- See private.age_bonus_points.
  bonus_points_per_year numeric not null,
  -- The Short course adjustment (#70): seconds added to a swim in a 25 m pool
  -- for each turn beyond the ones it makes in a 50 m pool.
  short_course_seconds_per_turn numeric not null,
  -- The season the row applies to, which the age bonus counts age up to. Not
  -- league.season, which is typed by hand and may not match the table.
  season_year integer not null,
  primary key (effective_from, gender, age_category_code)
);

alter table points_table enable row level security;
grant select on points_table to authenticated;

-- anon stays default-deny, with RLS on and no policy: the public results are
-- read through functions such as league_results. League-scoped tables
-- are readable by anyone holding a Role on the League, and writable by the
-- Roles that use them (private.has_league_role): Timekeepers the Timer
-- screen's tables, Placers the Position screen's, and Officials the rest.
-- The reference points table stays readable by any signed-in user.
-- Athletes belong to the Association, so reading and adding them follow Roles
-- held on any of its Leagues (private.has_association_role). Only an Admin of
-- the Association changes or deletes a stored athlete (ADR 0002).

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

create policy "Members can read their associations"
  on association for select
  to authenticated
  using (private.is_association_member(id));

create policy "Members can read their associations' organizations"
  on organization for select
  to authenticated
  using (private.is_association_member(association_id));

create policy "Members can read their associations' memberships"
  on association_member for select
  to authenticated
  using (private.is_association_member(association_id));

-- The Admin check reads the row's own association_id rather than going
-- through has_league_role, which looks the League up and so can't see a
-- League inserted by the same statement: creating one and reading it back
-- (insert ... returning) would otherwise fail.
create policy "Team members can read their leagues"
  on league for select
  to authenticated
  using (
    private.is_association_member(association_id, as_admin => true)
    or private.has_league_role(id)
  );

create policy "Admins can create leagues"
  on league for insert
  to authenticated
  with check (private.is_association_member(association_id, as_admin => true));

create policy "Admins can update leagues"
  on league for update
  to authenticated
  using (private.is_association_member(association_id, as_admin => true))
  with check (private.is_association_member(association_id, as_admin => true));

create policy "Admins can delete leagues"
  on league for delete
  to authenticated
  using (private.is_association_member(association_id, as_admin => true));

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

-- Admins manage every League team in their Association. There's no
-- delete: removing a Role ends its entry (see league_team_member above).
create policy "Team members can read their leagues' teams"
  on league_team_member for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Admins can add to league teams"
  on league_team_member for insert
  to authenticated
  with check (private.is_association_member(association_id, as_admin => true));

create policy "Admins can end league team entries"
  on league_team_member for update
  to authenticated
  using (private.is_association_member(association_id, as_admin => true))
  with check (private.is_association_member(association_id, as_admin => true));

revoke delete, truncate on league_team_member from anon, authenticated;

-- Only Admins see or change the Default team. Changing a Role is adding or
-- removing a row, so there's no update.
create policy "Admins can read their associations' default teams"
  on default_team_member for select
  to authenticated
  using (private.is_association_member(association_id, as_admin => true));

create policy "Admins can add to default teams"
  on default_team_member for insert
  to authenticated
  with check (private.is_association_member(association_id, as_admin => true));

create policy "Admins can remove from default teams"
  on default_team_member for delete
  to authenticated
  using (private.is_association_member(association_id, as_admin => true));

revoke update, truncate on default_team_member from anon, authenticated;

-- A new League's team starts as a copy of its Association's Default team.
-- security definer so the copy doesn't depend on the creator's own access
-- to either team; the League insert itself is still checked by RLS. Each
-- copied entry is written to the League's audit log like any other team
-- change (audit_league_team_change, below).
create function private.copy_default_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.league_team_member (league_id, user_id, role)
  select new.id, d.user_id, d.role
  from public.default_team_member d
  where d.association_id = new.association_id;
  return null;
end;
$$;

create trigger league_copy_default_team
  after insert on league
  for each row execute function private.copy_default_team();

create policy "Authenticated users can read points table"
  on points_table for select
  to authenticated
  using (true);

-- Capture and result tables.
--
-- A heat's identity is still the pair (league_id, run_heat), same as entry.
-- league_race (below) holds a heat's timer state, not a surrogate
-- id; position_capture/time_capture/run_result key on the pair directly
-- rather than a league_race FK.
--
-- position_capture/time_capture are immutable raw captures: rows are
-- never UPDATE'd or DELETE'd after insert. Corrections are soft-voids
-- (voided/void_reason) or overlay rows in run_result, never edits to the
-- capture tables themselves.

-- Every capture and operator note records its author (#36): the Member
-- whose session wrote it, whatever the phone sent. Voiding a capture
-- doesn't change who made it. Rows written before #36, and rows written
-- without a session (seeding), have no author; RLS only lets a signed-in
-- Member write, so everything written through the API has one. author_id
-- has no foreign key to auth.users, so a capture outlives its author's
-- account.
create function private.set_author()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := (select auth.uid());
  else
    new.author_id := old.author_id;
  end if;
  return new;
end;
$$;

create table position_capture (
  id text primary key,              -- ULID, client-generated (ADR 0011)
  league_id integer not null references league (id),
  run_heat integer not null,
  position integer not null,
  association_id integer not null default 0,
  athlete_no integer, -- null = skip, no scan attempted
  athlete_id integer, -- null = skip as well
  device_id text not null,
  scanned_at timestamptz not null,
  voided boolean not null default false,
  void_reason text,
  author_id uuid,
  constraint position_capture_athlete_check check ((athlete_no is null) = (athlete_id is null)),
  constraint position_capture_athlete_fkey foreign key (athlete_id, association_id, athlete_no)
    references athlete (id, association_id, athlete_no)
);

alter table position_capture enable row level security;
grant select, insert, update on position_capture to authenticated;

create trigger position_capture_set_association
  before insert or update on position_capture
  for each row execute function private.set_association_from_league();

create trigger position_capture_set_athlete_id
  before insert or update on position_capture
  for each row execute function private.set_athlete_id();

create index position_capture_athlete_idx on position_capture (athlete_id);

create trigger position_capture_set_author
  before insert or update on position_capture
  for each row execute function private.set_author();

create index position_capture_run_heat_idx
  on position_capture (league_id, run_heat);

create table time_capture (
  id text primary key,              -- ULID, client-generated (ADR 0011)
  league_id integer not null references league (id),
  run_heat integer not null,
  seq integer not null,
  elapsed_time text not null,       -- mm:SS.ss, see run_time format below
  is_placeholder boolean not null default false,
  device_id text not null,
  captured_at timestamptz not null,
  voided boolean not null default false,
  void_reason text,
  author_id uuid
);

alter table time_capture enable row level security;
grant select, insert, update on time_capture to authenticated;

create trigger time_capture_set_author
  before insert or update on time_capture
  for each row execute function private.set_author();

create index time_capture_run_heat_idx
  on time_capture (league_id, run_heat);

-- Heat-level timer start, kept separate from time_capture: this isn't a
-- finisher row, it's the clock anchor every elapsed_time in the heat is
-- measured against. One row per heat — upserted, not appended, so a second
-- operator (or the same operator after a refresh/dropped phone) reads the
-- same start instead of racing to create their own.
--
-- It also holds whether the heat is closed (ADR 0001): saving a heat's
-- reconciliation sets closed_at/closed_by, and there is no separate publish
-- gate. Reopening clears both, and the reason goes to audit_log. The
-- capture screens never write these columns — their upserts of the timer
-- start leave an existing row alone — so a close can't be undone by a phone
-- syncing its start late.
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
grant select, insert, update, delete on league_race to authenticated;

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

-- Most audit rows are about one League. Changes to the Association itself,
-- such as its Default team, belong to no League and name the Association
-- instead; a row names exactly one of the two.
create table audit_log (
  id uuid primary key default gen_random_uuid(),
  league_id integer references league (id),
  association_id integer references association (id),
  at timestamptz not null default now(),
  actor text not null,
  entity text not null,
  action text not null,
  before jsonb,
  after jsonb,
  reason text,
  check ((league_id is null) <> (association_id is null))
);

alter table audit_log enable row level security;
grant select, insert on audit_log to authenticated;

create index audit_log_league_idx on audit_log (league_id);
create index audit_log_association_idx on audit_log (association_id);

-- Captures are added and voided (the phones sync by upsert, so both insert
-- and update), never deleted. A capture is added if its author held the
-- Role when they made it (private.had_league_role), so one that syncs late
-- from a phone that was offline isn't lost when its Member has since left
-- the team. Voiding takes the Role now, or for the capture's own author
-- the Role they held when they made it: a void made offline, or a push
-- resent after its reply was lost, reaches the server as an update and
-- mustn't be refused once they've left. Authors can read their own
-- captures because the phones' upserts need the new row to be readable,
-- and a removed Member can read nothing else of the League.
create policy "Team members can read their leagues' position captures"
  on position_capture for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Authors can read their own position captures"
  on position_capture for select
  to authenticated
  using (author_id = (select auth.uid()));

create policy "Placers can add position captures"
  on position_capture for insert
  to authenticated
  with check (private.had_league_role(league_id, 'placer', scanned_at));

create policy "Placers can void position captures"
  on position_capture for update
  to authenticated
  using (
    private.has_league_role(league_id, 'placer')
    or (
      author_id = (select auth.uid())
      and private.had_league_role(league_id, 'placer', scanned_at)
    )
  )
  with check (
    private.has_league_role(league_id, 'placer')
    or (
      author_id = (select auth.uid())
      and private.had_league_role(league_id, 'placer', scanned_at)
    )
  );

create policy "Team members can read their leagues' time captures"
  on time_capture for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Authors can read their own time captures"
  on time_capture for select
  to authenticated
  using (author_id = (select auth.uid()));

create policy "Timekeepers can add time captures"
  on time_capture for insert
  to authenticated
  with check (private.had_league_role(league_id, 'timekeeper', captured_at));

create policy "Timekeepers can void time captures"
  on time_capture for update
  to authenticated
  using (
    private.has_league_role(league_id, 'timekeeper')
    or (
      author_id = (select auth.uid())
      and private.had_league_role(league_id, 'timekeeper', captured_at)
    )
  )
  with check (
    private.has_league_role(league_id, 'timekeeper')
    or (
      author_id = (select auth.uid())
      and private.had_league_role(league_id, 'timekeeper', captured_at)
    )
  );

-- Officials do anything to a heat. A Timekeeper starts, fills in and
-- resets a heat's clock, but only while the heat is open, and can't set
-- closed_at/closed_by: for a Timekeeper both the row before and the row
-- after have to be open, so they can neither close nor reopen a heat.
create policy "Team members can read their leagues' heats"
  on league_race for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Timekeepers can start heats, and Officials close them"
  on league_race for insert
  to authenticated
  with check (
    private.has_league_role(league_id, 'official')
    or (
      private.has_league_role(league_id, 'timekeeper')
      and closed_at is null and closed_by is null
    )
  );

create policy "Timekeepers can fill in open heats, and Officials close and reopen them"
  on league_race for update
  to authenticated
  using (
    private.has_league_role(league_id, 'official')
    or (private.has_league_role(league_id, 'timekeeper') and closed_at is null)
  )
  with check (
    private.has_league_role(league_id, 'official')
    or (
      private.has_league_role(league_id, 'timekeeper')
      and closed_at is null and closed_by is null
    )
  );

create policy "Timekeepers can reset open heats, and Officials any heat"
  on league_race for delete
  to authenticated
  using (
    private.has_league_role(league_id, 'official')
    or (private.has_league_role(league_id, 'timekeeper') and closed_at is null)
  );

-- A heat's Run results are exactly the athletes in its saved Reconciliation
-- (ADR 0006), so they are only written by save_reconciliation.
create policy "Officials can read their leagues' run results"
  on run_result for select
  to authenticated
  using (private.has_league_role(league_id, 'official'));

-- League team changes are written to the audit log here, not by the app,
-- so no change can skip it. security definer to read the Member's email
-- from auth.users and to write audit_log whatever the writer's own Roles.
create function private.audit_league_team_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_entry jsonb := jsonb_build_object(
    'league_id', new.league_id,
    'user_id', new.user_id,
    'email', (select email from auth.users where id = new.user_id),
    'role', new.role
  );
  actor text := coalesce((select auth.jwt() ->> 'email'), 'unknown');
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (league_id, actor, entity, action, after)
    values (new.league_id, actor, 'league_team', 'add-role', team_entry);
  elsif old.ended_at is null and new.ended_at is not null then
    insert into public.audit_log (league_id, actor, entity, action, before)
    values (new.league_id, actor, 'league_team', 'remove-role', team_entry);
  end if;
  return null;
end;
$$;

create trigger league_team_member_audit
  after insert or update on league_team_member
  for each row execute function private.audit_league_team_change();

-- Default team changes go to the Association's audit log, for the same
-- reasons as League team changes above.
create function private.audit_default_team_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed public.default_team_member;
  team_entry jsonb;
  actor text := coalesce((select auth.jwt() ->> 'email'), 'unknown');
begin
  if tg_op = 'INSERT' then
    changed := new;
  else
    changed := old;
  end if;
  team_entry := jsonb_build_object(
    'user_id', changed.user_id,
    'email', (select email from auth.users where id = changed.user_id),
    'role', changed.role
  );

  if tg_op = 'INSERT' then
    insert into public.audit_log (association_id, actor, entity, action, after)
    values (changed.association_id, actor, 'default_team', 'add-role', team_entry);
  else
    insert into public.audit_log (association_id, actor, entity, action, before)
    values (changed.association_id, actor, 'default_team', 'remove-role', team_entry);
  end if;
  return null;
end;
$$;

create trigger default_team_member_audit
  after insert or delete on default_team_member
  for each row execute function private.audit_default_team_change();

-- Nothing edits or removes an audit row once it's written. A League's rows
-- are read by its Officials, and an Association's own rows by its Admins.
create policy "Officials can read their leagues' audit log"
  on audit_log for select
  to authenticated
  using (private.has_league_role(league_id, 'official'));

create policy "Admins can read their associations' audit log"
  on audit_log for select
  to authenticated
  using (private.is_association_member(association_id, as_admin => true));

create policy "Officials can write their leagues' audit log"
  on audit_log for insert
  to authenticated
  with check (private.has_league_role(league_id, 'official'));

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

-- Operator notes (#19). Free text an operator writes on a capture screen to
-- help reconciliation correct an error they saw happen.
--
-- Append-only, and more strictly so than the capture tables: there is no
-- voided/void_reason pair here, because a note is never wrong — it is what
-- the operator said at the time. A correction is another note.
--
-- `anchor` is the latest active capture on the note's screen when it was
-- written: time_capture.seq for the Timer screen, position_capture.position
-- for the Position screen, and 0 before the first finisher. Anchoring on a
-- capture rather than a row number keeps the note with that capture while
-- the official inserts gaps or removes rows on reconciliation.
-- One column serves both screens; `screen` says which counter it is.

create table operator_note (
  id text primary key,              -- ULID, client-generated (ADR 0011)
  league_id integer not null references league (id),
  run_heat integer not null,
  anchor integer not null check (anchor >= 0),
  screen text not null check (screen in ('timer', 'position')),
  body text not null check (body <> ''),
  device_id text not null,
  created_at timestamptz not null,
  author_id uuid
);

alter table operator_note enable row level security;
grant select, insert on operator_note to authenticated;

create index operator_note_run_heat_idx
  on operator_note (league_id, run_heat);

create trigger operator_note_set_author
  before insert on operator_note
  for each row execute function private.set_author();

-- Insert and select only, so the never-edit rule holds at the database and
-- not just in the client. RLS covers update and delete; it does not cover
-- truncate, so that privilege is revoked outright — this is the one table
-- whose whole point is that nothing already written can change.
create policy "Team members can read their leagues' operator notes"
  on operator_note for select
  to authenticated
  using (private.has_league_role(league_id));

-- For the phones' upserts, as with captures.
create policy "Authors can read their own operator notes"
  on operator_note for select
  to authenticated
  using (author_id = (select auth.uid()));

-- A note is written on a capture screen, so it takes that screen's Role,
-- held when the note was written, like a capture.
create policy "Capture operators can add operator notes"
  on operator_note for insert
  to authenticated
  with check (
    case screen
      when 'timer' then private.had_league_role(league_id, 'timekeeper', created_at)
      when 'position' then private.had_league_role(league_id, 'placer', created_at)
    end
  );

revoke update, delete, truncate on operator_note from anon, authenticated;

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

-- Reconciliation subscribes to these tables so the screen
-- updates live as captures and notes sync in from field phones.
alter publication supabase_realtime add table position_capture;
alter publication supabase_realtime add table time_capture;
alter publication supabase_realtime add table operator_note;
-- Every phone subscribes to league_race so its capture screens stop or
-- resume taking captures as soon as a heat closes or reopens.
alter publication supabase_realtime add table league_race;
-- Callers see each other's check-ins live.
alter publication supabase_realtime add table call_room_check_in;
alter publication supabase_realtime add table swim_call_room_check_in;

-- Invitations (#34). An Admin invites someone by email to become a Member
-- of their Association, optionally with one Role on the Default team or on
-- one League's team (league_id null means the Default team). The link in
-- the email carries a secret that is stored only as a hash: nobody can read
-- secret_hash through the API, Admins included, and Admins only see the
-- other columns. Sending, cancelling and accepting all go through the
-- functions below, never direct writes.
--
-- "Open" means neither accepted nor cancelled, expired or not. An email has
-- at most one open Invitation per Association, and sending again replaces
-- it. A pending Invitation is an open one that hasn't expired.
--
-- league_id has no foreign key: a League that has since gone must not take
-- the Invitation with it, and accepting one skips the team entry instead.
create table invitation (
  id uuid primary key default gen_random_uuid(),
  association_id integer not null references association (id),
  email text not null check (email <> '' and email = lower(trim(email))),
  role league_role,
  league_id integer,
  secret_hash text not null,
  invited_by uuid not null,
  invited_by_email text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  cancelled_at timestamptz,
  check (league_id is null or role is not null),
  check (accepted_at is null or cancelled_at is null)
);

alter table invitation enable row level security;

create unique index invitation_open_idx
  on invitation (association_id, email)
  where accepted_at is null and cancelled_at is null;
create unique index invitation_secret_hash_idx on invitation (secret_hash);

revoke all on invitation from anon, authenticated;
grant select (
  id, association_id, email, role, league_id, invited_by, invited_by_email,
  created_at, expires_at, accepted_at, cancelled_at
) on invitation to authenticated;
-- Only the Invitation link reads it with the secret key, to find an open
-- Invitation by its hash; everything else goes through the functions below.
grant select on invitation to service_role;

create policy "Admins can read their associations' invitations"
  on invitation for select
  to authenticated
  using (private.is_association_member(association_id, as_admin => true));

-- Sends an Invitation on behalf of inviter_id, or replaces the Association's
-- open one for that email. Only the app's server calls this, with the
-- service role: it makes the secret, emails it and passes only its hash.
-- The browser must never choose the secret, or it could invite any email
-- (another Association's Admin, say) and follow its own link to sign in
-- as them.
create function public.send_invitation(
  target_association_id integer,
  invitee_email text,
  invitee_role league_role,
  invitee_league_id integer,
  new_secret_hash text,
  inviter_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized text := lower(trim(coalesce(invitee_email, '')));
  sender_email text := coalesce((select u.email from auth.users u where u.id = inviter_id), 'unknown');
  existing public.invitation;
  invitation_id uuid;
begin
  if inviter_id is null or not exists (
    select 1 from public.association_member m
    where m.association_id = target_association_id and m.user_id = inviter_id and m.is_admin
  ) then
    raise exception 'Only an Admin can invite Members' using errcode = '42501';
  end if;
  if normalized = '' or position('@' in normalized) = 0 then
    raise exception 'An invitation needs an email address' using errcode = '22023';
  end if;
  if coalesce(new_secret_hash, '') = '' then
    raise exception 'An invitation needs a secret' using errcode = '22023';
  end if;
  if invitee_league_id is not null and invitee_role is null then
    raise exception 'A league needs a role' using errcode = '22023';
  end if;
  if invitee_league_id is not null and not exists (
    select 1 from public.league l
    where l.id = invitee_league_id and l.association_id = target_association_id
  ) then
    raise exception 'That league does not exist' using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.association_member m
    join auth.users u on u.id = m.user_id
    where m.association_id = target_association_id and lower(u.email) = normalized
  ) then
    raise exception '% is already a Member', normalized using errcode = '23505';
  end if;

  select * into existing
  from public.invitation i
  where i.association_id = target_association_id
    and i.email = normalized
    and i.accepted_at is null
    and i.cancelled_at is null
  for update;

  if found then
    update public.invitation
    set role = invitee_role,
        league_id = invitee_league_id,
        secret_hash = new_secret_hash,
        invited_by = inviter_id,
        invited_by_email = sender_email,
        created_at = now(),
        expires_at = now() + interval '7 days'
    where id = existing.id
    returning id into invitation_id;

    insert into public.audit_log (association_id, actor, entity, action, before, after)
    values (
      target_association_id, sender_email, 'invitation', 'invitation.replaced',
      jsonb_build_object('email', normalized, 'role', existing.role, 'league_id', existing.league_id),
      jsonb_build_object('email', normalized, 'role', invitee_role, 'league_id', invitee_league_id)
    );
  else
    insert into public.invitation (
      association_id, email, role, league_id, secret_hash, invited_by, invited_by_email
    )
    values (
      target_association_id, normalized, invitee_role, invitee_league_id, new_secret_hash,
      inviter_id, sender_email
    )
    returning id into invitation_id;

    insert into public.audit_log (association_id, actor, entity, action, after)
    values (
      target_association_id, sender_email, 'invitation', 'invitation.sent',
      jsonb_build_object('email', normalized, 'role', invitee_role, 'league_id', invitee_league_id)
    );
  end if;

  return invitation_id;
end;
$$;

revoke execute on function public.send_invitation(integer, text, league_role, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.send_invitation(integer, text, league_role, integer, text, uuid) to service_role;

-- Cancels a pending Invitation. Anything else, including someone else's
-- Association's, is reported the same way as one that doesn't exist.
create function public.cancel_invitation(invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.invitation;
begin
  select * into target
  from public.invitation i
  where i.id = invitation_id
    and private.is_association_member(i.association_id, as_admin => true)
    and i.accepted_at is null
    and i.cancelled_at is null
    and i.expires_at > now()
  for update;

  if not found then
    raise exception 'No such pending invitation' using errcode = 'P0002';
  end if;

  update public.invitation set cancelled_at = now() where id = target.id;

  insert into public.audit_log (association_id, actor, entity, action, before)
  values (
    target.association_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'invitation', 'invitation.cancelled',
    jsonb_build_object('email', target.email, 'role', target.role, 'league_id', target.league_id)
  );
end;
$$;

revoke execute on function public.cancel_invitation(uuid) from public, anon;
grant execute on function public.cancel_invitation(uuid) to authenticated;

-- Accepts the Invitation behind a link's secret for a user whose email it
-- names: makes them a Member, adds the team entry if any (skipped if the
-- League has since gone), and uses the Invitation up. Only the app's server
-- calls this, with the service role, after it has worked out which user the
-- link's email belongs to; the email check here means it can still only
-- ever accept for the invited email. Returns where the invitee should land.
create function public.accept_invitation(secret_hash_in text, accepting_user uuid)
returns table (
  landing_association_id integer,
  landing_role league_role,
  landing_league_id integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.invitation;
  user_email text;
  applied_league_id integer;
begin
  select * into target
  from public.invitation i
  where i.secret_hash = secret_hash_in
    and i.accepted_at is null
    and i.cancelled_at is null
    and i.expires_at > now()
  for update;

  if not found then
    raise exception 'This invitation can no longer be used' using errcode = 'P0002';
  end if;

  select lower(u.email) into user_email from auth.users u where u.id = accepting_user;
  if user_email is distinct from target.email then
    raise exception 'This invitation is for a different email' using errcode = '42501';
  end if;

  update public.invitation set accepted_at = now() where id = target.id;

  insert into public.association_member (association_id, user_id)
  values (target.association_id, accepting_user)
  on conflict do nothing;

  if target.role is not null and target.league_id is null then
    insert into public.default_team_member (association_id, user_id, role)
    values (target.association_id, accepting_user, target.role)
    on conflict do nothing;
  elsif target.role is not null and exists (
    select 1 from public.league l
    where l.id = target.league_id and l.association_id = target.association_id
  ) then
    insert into public.league_team_member (league_id, user_id, role)
    values (target.league_id, accepting_user, target.role)
    on conflict (league_id, user_id, role) where ended_at is null do nothing;
    applied_league_id := target.league_id;
  end if;

  insert into public.audit_log (association_id, actor, entity, action, after)
  values (
    target.association_id, user_email, 'invitation', 'invitation.accepted',
    jsonb_build_object(
      'email', target.email, 'role', target.role, 'league_id', target.league_id,
      'league_team_entry_added', applied_league_id is not null
    )
  );

  return query select
    target.association_id,
    target.role,
    applied_league_id;
end;
$$;

revoke execute on function public.accept_invitation(text, uuid) from public, anon, authenticated;
grant execute on function public.accept_invitation(text, uuid) to service_role;

-- The Associations that have a pending Invitation for the signed-in
-- user's email, so a user who signs in before following the link isn't sent
-- to create an Association of their own. Invitations are otherwise
-- readable only by the Association's Admins.
create function public.my_pending_invitations()
returns table (association_name text, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.name, i.expires_at
  from public.invitation i
  join public.association a on a.id = i.association_id
  where i.email = lower((select auth.jwt() ->> 'email'))
    and i.accepted_at is null
    and i.cancelled_at is null
    and i.expires_at > now()
  order by i.expires_at;
$$;

revoke execute on function public.my_pending_invitations() from public, anon;
grant execute on function public.my_pending_invitations() to authenticated;

-- Managing Members and Admins (#35). An Admin makes another Member an
-- Admin, demotes an Admin, or removes a Member from the Association.
-- Nobody writes association_member directly; the functions below do, and
-- write each change to the Association's audit log.

-- An Association never loses its last Admin: the database refuses to
-- demote or remove the only one, however the change is made. A Member
-- going because the Association itself is being deleted is not a loss.
create function private.keep_last_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and not (old.is_admin and not new.is_admin) then
    return new;
  end if;
  if not old.is_admin then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE'
    and not exists (select 1 from public.association where id = old.association_id)
  then
    return old;
  end if;
  if not exists (
    select 1 from public.association_member m
    where m.association_id = old.association_id
      and m.user_id <> old.user_id
      and m.is_admin
  ) then
    raise exception 'An association must keep at least one Admin' using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger association_member_keep_last_admin
  before update or delete on association_member
  for each row execute function private.keep_last_admin();

-- A removed Member's League team entries are ended, not deleted, so the
-- teams' history survives them. That means a team entry can outlive its
-- membership, so there is no foreign key to association_member; instead a check
-- runs when an entry is added. It runs after set_association_from_league
-- (triggers fire in name order) so it sees the entry's Association.
create function private.league_team_member_requires_member()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.association_member m
    where m.association_id = new.association_id and m.user_id = new.user_id
  ) then
    raise exception 'Only a Member of the association can be on a league team'
      using errcode = '23503';
  end if;
  return new;
end;
$$;

create trigger league_team_member_validate_member
  before insert on league_team_member
  for each row execute function private.league_team_member_requires_member();

-- Makes a Member an Admin, or demotes an Admin back to an ordinary Member.
-- Does nothing if they already are what was asked for. Demoting the last
-- Admin is refused by keep_last_admin.
create function public.set_member_admin(target_association_id integer, member_user_id uuid, make_admin boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.association_member;
  member_email text;
begin
  if not private.is_association_member(target_association_id, as_admin => true) then
    raise exception 'Only an Admin can manage Members' using errcode = '42501';
  end if;

  select * into target
  from public.association_member m
  where m.association_id = target_association_id and m.user_id = member_user_id
  for update;
  if not found then
    raise exception 'No such Member' using errcode = 'P0002';
  end if;
  if target.is_admin = make_admin then
    return;
  end if;

  update public.association_member
  set is_admin = make_admin
  where association_id = target_association_id and user_id = member_user_id;

  select u.email into member_email from auth.users u where u.id = member_user_id;
  insert into public.audit_log (association_id, actor, entity, action, before, after)
  values (
    target_association_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'member',
    case when make_admin then 'member.made-admin' else 'member.demoted' end,
    jsonb_build_object('user_id', member_user_id, 'email', member_email, 'is_admin', target.is_admin),
    jsonb_build_object('user_id', member_user_id, 'email', member_email, 'is_admin', make_admin)
  );
end;
$$;

revoke execute on function public.set_member_admin(integer, uuid, boolean) from public, anon;
grant execute on function public.set_member_admin(integer, uuid, boolean) to authenticated;

-- Removes a Member from the Association. Their entries on its Default
-- team go, and their entries on its Leagues' teams are ended, so they lose
-- access to every League of the Association. Removing the last Admin is
-- refused by keep_last_admin.
create function public.remove_member(target_association_id integer, member_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.association_member;
  member_email text;
begin
  if not private.is_association_member(target_association_id, as_admin => true) then
    raise exception 'Only an Admin can manage Members' using errcode = '42501';
  end if;

  select * into target
  from public.association_member m
  where m.association_id = target_association_id and m.user_id = member_user_id
  for update;
  if not found then
    raise exception 'No such Member' using errcode = 'P0002';
  end if;

  update public.league_team_member
  set ended_at = now()
  where association_id = target_association_id and user_id = member_user_id and ended_at is null;

  delete from public.default_team_member
  where association_id = target_association_id and user_id = member_user_id;

  delete from public.association_member
  where association_id = target_association_id and user_id = member_user_id;

  select u.email into member_email from auth.users u where u.id = member_user_id;
  insert into public.audit_log (association_id, actor, entity, action, before)
  values (
    target_association_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'member',
    'member.removed',
    jsonb_build_object('user_id', member_user_id, 'email', member_email, 'is_admin', target.is_admin)
  );
end;
$$;

revoke execute on function public.remove_member(integer, uuid) from public, anon;
grant execute on function public.remove_member(integer, uuid) to authenticated;

-- Visibility and the Results slug (#28). Visibility says who can see a
-- League's published results without signing in; the Results slug is the
-- part of the results address that identifies the League. A Public League
-- has a readable slug an Admin can change, a Protected League a random one
-- (which is its Results link), and a Private League none.
-- Lowercase letters and digits with single hyphens between them, and no
-- hyphen at either end. Mirrors normaliseSlug in lib/results/slug.ts.
create function private.normalise_slug(input text)
returns text
language sql
immutable
set search_path = ''
as $$
  select trim(both '-' from regexp_replace(lower(input), '[^a-z0-9]+', '-', 'g'));
$$;

-- The default Public slug: the Organization name and League name,
-- hyphenated, with a counter (-2, -3, ...) until no League has it. Mirrors
-- defaultSlug in lib/results/slug.ts. The unique constraint is the real
-- guard; two Leagues created at the same moment can still race here, and
-- the loser's insert fails and is retried.
create function private.default_results_slug(target_organization_id integer, league_name text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  base text;
  candidate text;
  n integer := 1;
begin
  select private.normalise_slug(o.name || ' ' || league_name) into base
  from public.organization o where o.id = target_organization_id;
  base := trim(both '-' from left(coalesce(base, ''), 80));
  if char_length(base) < 3 then
    base := 'league';
  end if;
  loop
    candidate := case when n = 1 then base else
      trim(both '-' from left(base, 80 - char_length('-' || n))) || '-' || n end;
    exit when not exists (select 1 from public.league l where l.results_slug = candidate);
    n := n + 1;
  end loop;
  return candidate;
end;
$$;

-- Every existing League was visible only to its Members, and Public is the
-- new default, so each gets its default slug.
do $$
declare
  l record;
begin
  for l in select id, organization_id, name from public.league order by id loop
    update public.league
    set results_slug = private.default_results_slug(l.organization_id, l.name)
    where id = l.id;
  end loop;
end;
$$;

-- A League created without a slug (a test fixture, a script) gets the
-- default Public one. The app sets its own, so it can retry on a collision.
create function private.set_default_results_slug()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.visibility = 'public' and new.results_slug is null then
    new.results_slug := private.default_results_slug(new.organization_id, new.name);
  end if;
  return new;
end;
$$;

create trigger league_default_results_slug
  before insert on league
  for each row execute function private.set_default_results_slug();

alter table league
  add constraint league_results_slug_key unique (results_slug),
  add constraint league_results_slug_format check (
    coalesce(
      case visibility
        when 'private' then results_slug is null
        when 'public' then
          results_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
          and char_length(results_slug) between 3 and 80
        -- Random: 22 or more URL-safe characters including an uppercase
        -- letter, so it can never be a valid custom slug.
        else results_slug ~ '^[A-Za-z0-9_-]{22,}$' and results_slug ~ '[A-Z]'
      end,
      false
    )
  );

-- The age bonus (#78): points for each year an athlete is above the bottom of
-- their age band at the end of the season year, never below 0. A missing birth
-- year gives 0. The one place the formula lives.
create function private.age_bonus_points(
  season_year integer,
  birth_year integer,
  age_from integer,
  bonus_points_per_year numeric
)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select greatest(
    0,
    coalesce((season_year - birth_year - age_from) * bonus_points_per_year, 0)
  );
$$;

-- Every athlete entered in a League with their published times: a run time
-- once its heat is Closed (ADR 0001), a swim time whenever it is recorded and
-- ok. With ok runs in several Closed heats, the roster heat's counts, else the
-- lowest-numbered heat's, as in the export (ADR 0008). Shared by the public
-- results and the Medals screen, so the two can't disagree. Athletes with no
-- time at all are included; callers decide. The age
-- bonus comes from the points table row that applies on the League's date, for
-- the age category on the entry, so an Unclassified athlete has a null bonus.
-- missing_age says the row has a bonus rate above 0 but no birth year to use it
-- with. birth_year is never returned. athlete_id is for the callers to look
-- athletes up by, not to pass on.
create function private.published_times(target_league_id integer)
returns table (
  athlete_id integer,
  athlete_no integer,
  full_name text,
  gender public.gender,
  age_category_code text,
  run_time text,
  swim_time text,
  bonus_points numeric,
  missing_age boolean
)
language sql
stable
set search_path = ''
as $$
  select e.athlete_id, e.athlete_no, a.full_name, a.gender, e.age_category_code,
    run.run_time, swim.swim_time, bonus.bonus_points,
    coalesce(bonus.missing_age, false)
  from public.entry e
  join public.athlete a on a.id = e.athlete_id
  left join lateral (
    select rr.run_time
    from public.run_result rr
    join public.league_race r
      on r.league_id = rr.league_id and r.run_heat = rr.run_heat
    where rr.league_id = e.league_id
      and rr.athlete_id = e.athlete_id
      and rr.status = 'ok'
      and rr.run_time is not null
      and r.closed_at is not null
    order by rr.run_heat = e.run_heat desc, rr.run_heat
    limit 1
  ) run on true
  left join lateral (
    select sr.swim_time
    from public.swim_result sr
    where sr.league_id = e.league_id
      and sr.athlete_id = e.athlete_id
      and sr.status = 'ok'
      and sr.swim_time is not null
  ) swim on true
  left join lateral (
    select private.age_bonus_points(
      p.season_year, a.birth_year, p.age_from, p.bonus_points_per_year
    ) as bonus_points,
    a.birth_year is null and p.bonus_points_per_year > 0 as missing_age
    from public.points_table p
    join public.league l on l.id = e.league_id
    where p.gender = a.gender
      and p.age_category_code = e.age_category_code
      and p.effective_from = (
        select max(p2.effective_from) from public.points_table p2
        where p2.effective_from <= l.league_date
      )
  ) bonus on true
  where e.league_id = target_league_id;
$$;

-- The points table that applies on a League's date, as the results need it.
create function private.league_points_table(target_league_id integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'gender', p.gender,
        'age_category_code', p.age_category_code,
        'age_category_label', p.age_category_label,
        'sort_order', p.sort_order,
        'run_base_time', p.run_base_time,
        'run_points_per_second', p.run_points_per_second,
        'swim_distance_m', p.swim_distance_m,
        'swim_base_time', p.swim_base_time,
        'swim_points_per_second', p.swim_points_per_second,
        'short_course_seconds_per_turn', p.short_course_seconds_per_turn
      )
      order by p.gender, p.sort_order
    )
    from public.points_table p
    join public.league l on l.id = target_league_id
    where p.effective_from = (
      select max(p2.effective_from) from public.points_table p2
      where p2.effective_from <= l.league_date
    )
  ), '[]'::jsonb);
$$;

revoke execute on function private.age_bonus_points(integer, integer, integer, numeric) from public, anon, authenticated;
revoke execute on function private.published_times(integer) from public, anon, authenticated;
revoke execute on function private.league_points_table(integer) from public, anon, authenticated;

-- Published results for anyone: the heat counts and, per athlete, the times
-- that are published, with the points table that applies on the League's
-- date, and the age bonus. Athlete numbers and birth years are not returned,
-- and an athlete with no time at all is left out: they did not show up.
create function public.league_results(slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'league_id', l.id,
    'name', l.name,
    'organization_name', o.name,
    'league_date', l.league_date,
    'season', l.season,
    'visibility', l.visibility,
    'pool_length_m', l.pool_length_m,
    'heats_total', (
      select count(distinct e.run_heat) from public.entry e where e.league_id = l.id
    ),
    'heats_closed', (
      select count(distinct r.run_heat) from public.league_race r
      where r.league_id = l.id and r.closed_at is not null
        and exists (
          select 1 from public.entry e
          where e.league_id = l.id and e.run_heat = r.run_heat
        )
    ),
    'athletes', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'full_name', t.full_name,
          'gender', t.gender,
          'age_category_code', t.age_category_code,
          'run_time', t.run_time,
          'swim_time', t.swim_time,
          'bonus_points', t.bonus_points
        )
        order by t.full_name, t.athlete_no
      )
      from private.published_times(l.id) t
      where t.run_time is not null or t.swim_time is not null
    ), '[]'::jsonb),
    'points_table', private.league_points_table(l.id)
  )
  from public.league l
  join public.organization o on o.id = l.organization_id
  where l.results_slug = slug and l.visibility <> 'private';
$$;

revoke execute on function public.league_results(text) from public;
grant execute on function public.league_results(text) to anon, authenticated;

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

-- The Featured league for the home page: the Public League with the latest
-- date on or before today (South African time), across all Associations,
-- the newest League winning a tie on date. No row when none qualifies.
-- Protected and Private Leagues are never returned. security definer so anon
-- needs no access to the tables.
create function public.featured_league()
returns table (name text, organization_name text, league_date date, results_slug text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.name, o.name, l.league_date, l.results_slug
  from public.league l
  join public.organization o on o.id = l.organization_id
  where l.visibility = 'public'
    and l.league_date <= (now() at time zone 'Africa/Johannesburg')::date
  order by l.league_date desc, l.id desc
  limit 1;
$$;

revoke execute on function public.featured_league() from public;
grant execute on function public.featured_league() to anon, authenticated;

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
-- position_capture_id and time_capture_id. One transaction stores the rows
-- as the heat's record, replaces its Run results, closes the heat (ADR 0001)
-- and audits the Reconciliation and Run results before and after. Returns
-- when the heat closed.
create function public.save_reconciliation(
  target_league_id integer,
  target_run_heat integer,
  reconciliation jsonb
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

revoke execute on function public.save_reconciliation(integer, integer, jsonb) from public, anon;
grant execute on function public.save_reconciliation(integer, integer, jsonb) to authenticated;

-- Medals presented (#76): an Official's mark that a gender and age category's
-- medals have been handed out, with the podium as it was then, so the Medals
-- screen can say when it has changed since. Never shown on the public results.
-- Unclassified athletes get no medals, so a group always has an age category.
create table medal_presentation (
  league_id integer not null references league (id),
  gender gender not null,
  age_category_code text not null,
  -- [{ "athlete_no": 12, "medal_place": 1 }, ...]
  podium jsonb not null check (jsonb_typeof(podium) = 'array'),
  presented_at timestamptz not null default now(),
  presented_by uuid,
  primary key (league_id, gender, age_category_code)
);

alter table medal_presentation enable row level security;

-- Granted explicitly: a project that doesn't automatically expose new tables
-- gives no default privileges (#94).
grant select, insert, update, delete on medal_presentation to authenticated;

-- The time and the Member are the database's, whatever the client sent, and
-- marking a group again restamps both.
create function private.stamp_medal_presentation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.presented_at := now();
  new.presented_by := (select auth.uid());
  return new;
end;
$$;

create trigger medal_presentation_stamp
  before insert or update on medal_presentation
  for each row execute function private.stamp_medal_presentation();

create policy "Officials can read their leagues' medal presentations"
  on medal_presentation for select
  to authenticated
  using (private.has_league_role(league_id, 'official'));

create policy "Officials can mark medals presented"
  on medal_presentation for insert
  to authenticated
  with check (private.has_league_role(league_id, 'official'));

create policy "Officials can mark medals presented again"
  on medal_presentation for update
  to authenticated
  using (private.has_league_role(league_id, 'official'))
  with check (private.has_league_role(league_id, 'official'));

create policy "Officials can clear medals presented"
  on medal_presentation for delete
  to authenticated
  using (private.has_league_role(league_id, 'official'));

-- What the Medals screen ranks (#76): the same published times and points
-- table as league_results, for any League an Official is on, whatever its
-- Visibility. Athlete numbers are returned, and athletes with no time are
-- too, so the screen can count who is still missing one: roster_heat_closed
-- tells it who with no time may still race. Each has their age bonus and
-- whether their age is missing; birth years are never returned.
create function public.league_medals(target_league_id integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_league_role(target_league_id, 'official') then
    raise exception 'Only an Official of the League can see its medals'
      using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
      'pool_length_m', l.pool_length_m,
      'athletes', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'athlete_no', t.athlete_no,
            'full_name', t.full_name,
            'gender', t.gender,
            'age_category_code', t.age_category_code,
            'run_time', t.run_time,
            'swim_time', t.swim_time,
            'bonus_points', t.bonus_points,
            'missing_age', t.missing_age,
            'roster_heat_closed', (
              select private.heat_is_closed(e.league_id, e.run_heat)
              from public.entry e
              where e.league_id = l.id and e.athlete_id = t.athlete_id
            )
          )
          order by t.full_name, t.athlete_no
        )
        from private.published_times(l.id) t
      ), '[]'::jsonb),
      'points_table', private.league_points_table(l.id)
    )
    from public.league l
    where l.id = target_league_id
  );
end;
$$;

revoke execute on function public.league_medals(integer) from public, anon;
grant execute on function public.league_medals(integer) to authenticated;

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
