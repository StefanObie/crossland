-- Leagues, their teams, who may do what on them, and the audit log.

create type league_visibility as enum ('public', 'protected', 'private');

-- A League's Association and Organization are fixed once it's created (see
-- league_association_is_fixed and league_organization_is_fixed below). It
-- keeps its Association next to its Organization because its rows that name
-- an athlete take theirs from it (set_association_from_league below). The
-- foreign key on both columns makes sure they agree.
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
  -- Its part of an address (ADR 0004), such as league-1-2027-03-06. First
  -- made by league_set_address_name below, so the default is never stored.
  address_name text not null default '',
  constraint league_organization_fkey foreign key (organization_id, association_id)
    references organization (id, association_id),
  constraint league_address_name_key unique (organization_id, address_name),
  constraint league_address_name_format
    check (address_name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(address_name) <= 80)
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
-- league_default_results_slug and league_set_address_name need the
-- Organization, so this name has to sort before those.
create trigger league_choose_organization
  before insert on league
  for each row execute function private.choose_league_organization();

create trigger league_set_address_name
  before insert on league
  for each row execute function private.set_address_name();

-- An Admin may update a League, but its address name only with change_address
-- (below), which keeps the old one. That function runs as its owner, postgres,
-- and an update from the browser as authenticated. Associations and
-- Organizations have no update grant, so they need no such trigger.
create function private.league_address_name_is_fixed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.address_name is distinct from old.address_name
    and current_user <> 'postgres'
  then
    raise exception 'A league''s address name can only be changed by change_address';
  end if;
  return new;
end;
$$;

create trigger league_address_name_is_fixed
  before update on league
  for each row execute function private.league_address_name_is_fixed();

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

-- League teams (#32). A Member has no access to a League unless they're on
-- its team or are an Admin, of either kind, of its Organization. Each row is one Role held
-- by one Member; a Member holding several Roles has several rows. Removing
-- a Role ends its row (ended_at) rather than deleting it, so the team's
-- history is kept, and a row once ended stays ended: giving the Role back
-- adds a new row. Admin isn't a team Role — Organization Admin is
-- organization_member.is_admin, and Association Admin is association_admin.
create type league_role as enum ('official', 'timekeeper', 'placer', 'caller');

-- association_id is copied from the League by set_association_from_league
-- (above). league_team_member_requires_member (below) only lets Members of
-- the Organization that hosts the League on its team. It's a trigger rather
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

-- Access helpers: the one place access is decided, used by every policy.
-- security definer so they can read organization_member and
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

-- Whether the current user is an Admin, of either kind, of the Organization
-- that hosts the League. accessTo in lib/access/league-access.ts repeats this
-- rule for the app. False for a League that doesn't exist.
create function private.is_league_admin(target_league_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.league l
    where l.id = target_league_id
      and private.is_organization_member(l.organization_id, as_admin => true)
  );
$$;

-- Whether the current user holds at least min_role on the League: an
-- Admin of its Organization, or on its team with a Role that covers
-- min_role. With no min_role, whether they hold any Role there, which is
-- what it takes to read the League's row. leagues_without_role (below) gives
-- other Members its name, date and host. False for a League that doesn't exist.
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
  select private.is_league_admin(target_league_id)
    or exists (
      select 1 from public.league_team_member t
      where t.league_id = target_league_id
        and t.user_id = (select auth.uid())
        and t.ended_at is null
        and private.role_covers(t.role, min_role)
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
-- Association, or is Admin of any of its Organizations. Athletes belong to the Association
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

-- anon stays default-deny, with RLS on and no policy: the public results are
-- read through functions such as league_results. League-scoped tables
-- are readable by anyone holding a Role on the League, and writable by the
-- Roles that use them (private.has_league_role): Timekeepers the Timer
-- screen's tables, Placers the Position screen's, and Officials the rest.
-- The reference points table stays readable by any signed-in user.
-- Athletes belong to the Association, so reading and adding them follow Roles
-- held on any of its Leagues (private.has_association_role). Only an
-- Association Admin changes or deletes a stored athlete (ADR 0002,
-- private.is_association_admin).

-- The Admin check reads the row's own organization_id rather than going
-- through has_league_role, which looks the League up and so can't see a
-- League inserted by the same statement: creating one and reading it back
-- (insert ... returning) would otherwise fail.
create policy "Team members can read their leagues"
  on league for select
  to authenticated
  using (
    private.is_organization_member(organization_id, as_admin => true)
    or private.has_league_role(id)
  );

-- The Leagues of the Association that the policy above hides from the current
-- user, for the Leagues tab (#99). A Member sees the name, date and host of
-- every League whatever its Visibility, and nothing more without a Role (Member
-- in GLOSSARY.md, whose venue isn't stored yet), so this returns no id either.
-- Nothing for anyone outside the Association. security definer because that
-- policy hides the whole row.
create function public.leagues_without_role(target_association_id integer)
returns table (name text, league_date date, organization_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.name, l.league_date, o.name
  from public.league l
  join public.organization o on o.id = l.organization_id
  where l.association_id = target_association_id
    and private.is_association_member(target_association_id)
    and not private.has_league_role(l.id)
  order by l.league_date, l.name, l.id;
$$;

revoke execute on function public.leagues_without_role(integer) from public, anon;
grant execute on function public.leagues_without_role(integer) to authenticated;

-- Whether the Organization has a League with this address name that the
-- current user has no Role on, so that findLeague in
-- lib/access/league-access.ts can tell a hidden League from an address that
-- doesn't exist (ADR 0004). Only yes or no, and always no for anyone outside
-- the Organization's Association. security definer because the policy above
-- hides the row.
create function public.has_league_without_role(
  target_organization_id integer,
  target_address_name text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.league l
    where l.organization_id = target_organization_id
      and l.address_name = target_address_name
      and private.is_association_member(l.association_id)
      and not private.has_league_role(l.id)
  );
$$;

revoke execute on function public.has_league_without_role(integer, text) from public, anon;
grant execute on function public.has_league_without_role(integer, text) to authenticated;

create policy "Admins can create leagues"
  on league for insert
  to authenticated
  with check (private.is_organization_member(organization_id, as_admin => true));

create policy "Admins can update leagues"
  on league for update
  to authenticated
  using (private.is_organization_member(organization_id, as_admin => true))
  with check (private.is_organization_member(organization_id, as_admin => true));

create policy "Admins can delete leagues"
  on league for delete
  to authenticated
  using (private.is_organization_member(organization_id, as_admin => true));

-- Admins manage every League team in their Organization. There's no
-- delete: removing a Role ends its entry (see league_team_member above).
create policy "Team members can read their leagues' teams"
  on league_team_member for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Admins can add to league teams"
  on league_team_member for insert
  to authenticated
  with check (private.is_league_admin(league_id));

create policy "Admins can end league team entries"
  on league_team_member for update
  to authenticated
  using (private.is_league_admin(league_id))
  with check (private.is_league_admin(league_id));

revoke delete, truncate on league_team_member from anon, authenticated;

-- Most audit rows are about one League. Changes to the Association itself, such
-- as an athlete's, belong to no League and name the Association instead; a row
-- names exactly one of the two. A row about a Member, an Invitation or a
-- Default team also names the Organization it belongs to (#95, #96).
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
  organization_id integer,
  check ((league_id is null) <> (association_id is null)),
  constraint audit_log_organization_check
    check (organization_id is null or association_id is not null),
  constraint audit_log_organization_fkey foreign key (organization_id, association_id)
    references organization (id, association_id)
);

alter table audit_log enable row level security;
grant select, insert on audit_log to authenticated;

create index audit_log_league_idx on audit_log (league_id);
create index audit_log_association_idx on audit_log (association_id);
create index audit_log_organization_idx on audit_log (organization_id);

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

-- Nothing edits or removes an audit row once it's written. A League's rows
-- are read by its Officials.
create policy "Officials can read their leagues' audit log"
  on audit_log for select
  to authenticated
  using (private.has_league_role(league_id, 'official'));

-- An entry that names an Organization is read by that Organization's Admins,
-- and any other entry of the Association by the Admins of all its
-- Organizations. The exception is an entry about a Member, a Default team or
-- an Invitation that names none: it is older than #95 and #96, or about an
-- Invitation to be Association Admin. Once there is a second Organization,
-- only an Association Admin reads those, because nothing says whose they are.
create policy "Admins can read their organizations' audit log"
  on audit_log for select
  to authenticated
  using (
    private.is_association_admin(association_id)
    or private.is_organization_member(organization_id, as_admin => true)
    or (
      organization_id is null
      and private.is_association_member(association_id, as_admin => true)
      and (
        entity not in ('member', 'default_team', 'invitation')
        or (
          select count(*) from public.organization o
          where o.association_id = audit_log.association_id
        ) = 1
      )
    )
  );

create policy "Officials can write their leagues' audit log"
  on audit_log for insert
  to authenticated
  with check (private.has_league_role(league_id, 'official'));

-- A removed Member's League team entries are ended, not deleted, so the
-- teams' history survives them. That means a team entry can outlive its
-- membership, so there is no foreign key to organization_member; instead a
-- check runs when an entry is added. Like a foreign key, it runs after RLS has
-- let the writer in and sees every membership, so it tells nobody else who is
-- a Member. It also locks the membership, so someone being removed at the same
-- moment can't end up on the team.
create function private.league_team_member_requires_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
  from public.league l
  join public.organization_member m on m.organization_id = l.organization_id
  where l.id = new.league_id and m.user_id = new.user_id
  for key share of m;
  if not found then
    raise exception 'Only a Member of the organization that hosts the league can be on its team'
      using errcode = '23503';
  end if;
  return null;
end;
$$;

create trigger league_team_member_validate_member
  after insert on league_team_member
  for each row execute function private.league_team_member_requires_member();

-- Visibility and the Results slug (#28). Visibility says who can see a
-- League's published results without signing in; the Results slug is the
-- part of the results address that identifies the League. A Public League
-- has a readable slug an Admin can change, a Protected League a random one
-- (which is its Results link), and a Private League none.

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

-- The Featured league for the home page: the Public League with the latest
-- date on or before today (South African time), across the Associations that
-- may be featured and whose results aren't hidden (#93), the newest League
-- winning a tie on date. No row when none qualifies.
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
  join public.association a on a.id = l.association_id
  where l.visibility = 'public'
    and a.may_be_featured
    and not a.results_hidden
    and l.league_date <= (now() at time zone 'Africa/Johannesburg')::date
  order by l.league_date desc, l.id desc
  limit 1;
$$;

revoke execute on function public.featured_league() from public;
grant execute on function public.featured_league() to anon, authenticated;

-- Old address names (#103, ADR 0004). A row belongs to the most specific of the
-- three it names: with no Organization it is the Association's own old one, and
-- with no League the Organization's. Only change_address writes here. The app
-- forwards an old address to the page at the new one.
create table old_address (
  id integer primary key generated always as identity,
  association_id integer not null references association (id) on delete cascade,
  organization_id integer,
  league_id integer references league (id) on delete cascade,
  address_name text not null,
  constraint old_address_organization_fkey foreign key (organization_id, association_id)
    references organization (id, association_id) on delete cascade,
  constraint old_address_league_check
    check (league_id is null or organization_id is not null)
);

-- An old address belongs to one thing in its place: the whole app, the
-- Association or the Organization. These also serve looking one up.
create unique index old_address_association_key on old_address (address_name)
  where organization_id is null;
create unique index old_address_organization_key on old_address (association_id, address_name)
  where organization_id is not null and league_id is null;
create unique index old_address_league_key on old_address (organization_id, address_name)
  where league_id is not null;

alter table old_address enable row level security;
grant select on old_address to authenticated;

-- Whoever can read what an old address belonged to can read the old address.
-- To everyone else it looks like one that never existed.
create policy "Members can read old addresses of what they can read"
  on old_address for select
  to authenticated
  using (
    case
      when league_id is null then private.is_association_member(association_id)
      else private.has_league_role(league_id)
    end
  );

-- An Admin changes the address name of an Association, Organization or League,
-- named by its level and id. An Association Admin may change all three in their
-- Association, an Organization Admin those of their own Organization and its
-- Leagues. Returns the name as it is saved: tidied, like a Results slug, but
-- never altered to fit. Its messages are shown to the user.
--
-- ADR 0004 says what a League's holds. leagueAddressName in
-- lib/leagues/address.ts puts the date after what the Admin types, and this
-- refuses one without it. A counter after the date only comes from the
-- database, so it is refused too, unless the League had that very name before.
create function public.change_address(level text, target_id integer, new_address_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  tidied text := private.normalise_slug(new_address_name);
  target_association_id integer;
  target_organization_id integer;
  target_league_id integer;
  target_date date;
  old_name text;
  had_before boolean;
  taken boolean;
begin
  -- The lock set_address_name takes, so nothing new gets this name meanwhile.
  perform pg_advisory_xact_lock(hashtext('address_name'));

  case level
    when 'association' then
      select a.id, a.address_name into target_association_id, old_name
      from public.association a
      where a.id = target_id and private.is_association_admin(a.id);
    when 'organization' then
      select o.association_id, o.id, o.address_name
      into target_association_id, target_organization_id, old_name
      from public.organization o
      where o.id = target_id and private.is_organization_member(o.id, as_admin => true);
    when 'league' then
      select l.association_id, l.organization_id, l.id, l.league_date, l.address_name
      into target_association_id, target_organization_id, target_league_id, target_date, old_name
      from public.league l
      where l.id = target_id and private.is_league_admin(l.id);
    else
      raise exception 'Only an association, organization or league has an address'
        using errcode = '22023';
  end case;
  if target_association_id is null then
    raise exception 'Only an Admin can change this address.' using errcode = '42501';
  end if;

  if tidied = old_name then
    return old_name;
  end if;
  if coalesce(tidied, '') = '' or char_length(tidied) > 80 then
    raise exception 'Use 1 to 80 letters, digits and hyphens.' using errcode = '22023';
  end if;

  select exists (
    select 1 from public.old_address past
    where past.association_id = target_association_id
      and past.organization_id is not distinct from target_organization_id
      and past.league_id is not distinct from target_league_id
      and past.address_name = tidied
  ) into had_before;

  -- One the League had before may have a counter after the date.
  if target_league_id is not null and not had_before
    and right(tidied, 11) <> '-' || to_char(target_date, 'YYYY-MM-DD')
  then
    raise exception 'A league''s address has to end in its date, %.',
      to_char(target_date, 'YYYY-MM-DD')
      using errcode = '22023';
  end if;

  if level = 'association' and tidied = any (private.reserved_address_names()) then
    raise exception 'The app keeps that address for its own pages. Choose another one.'
      using errcode = '23505';
  end if;

  -- Nothing else can have one that this had before.
  taken := not had_before and case level
    when 'association' then
      exists (select 1 from public.association a where a.address_name = tidied)
      or exists (
        select 1 from public.old_address past
        where past.organization_id is null and past.address_name = tidied
      )
    when 'organization' then
      exists (
        select 1 from public.organization o
        where o.association_id = target_association_id and o.address_name = tidied
      )
      or exists (
        select 1 from public.old_address past
        where past.association_id = target_association_id
          and past.organization_id is not null and past.league_id is null
          and past.address_name = tidied
      )
    else
      exists (
        select 1 from public.league l
        where l.organization_id = target_organization_id and l.address_name = tidied
      )
      or exists (
        select 1 from public.old_address past
        where past.organization_id = target_organization_id
          and past.league_id is not null and past.address_name = tidied
      )
  end;
  if taken then
    raise exception 'That address is already taken. Choose another one.' using errcode = '23505';
  end if;

  case level
    when 'association' then
      update public.association set address_name = tidied where id = target_id;
    when 'organization' then
      update public.organization set address_name = tidied where id = target_id;
    else
      update public.league set address_name = tidied where id = target_id;
  end case;

  delete from public.old_address past
  where past.association_id = target_association_id
    and past.organization_id is not distinct from target_organization_id
    and past.league_id is not distinct from target_league_id
    and past.address_name = tidied;
  insert into public.old_address (association_id, organization_id, league_id, address_name)
  values (target_association_id, target_organization_id, target_league_id, old_name);

  -- A League's entry names only the League (see audit_log).
  insert into public.audit_log
    (league_id, association_id, organization_id, actor, entity, action, before, after)
  values (
    target_league_id,
    case when target_league_id is null then target_association_id end,
    case when target_league_id is null then target_organization_id end,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'address_name',
    'change',
    jsonb_build_object('address_name', old_name),
    jsonb_build_object('address_name', tidied)
  );

  return tidied;
end;
$$;

revoke execute on function public.change_address(text, integer, text) from public, anon;
grant execute on function public.change_address(text, integer, text) to authenticated;
