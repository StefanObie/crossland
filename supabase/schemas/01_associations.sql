-- The schema for helpers and the default privileges, then Associations, their
-- Organizations and the Members of those.

-- Holds security definer helpers and trigger functions. Not in the API's
-- exposed schemas, so nothing here is callable as an RPC.
create schema private;

grant usage on schema private to authenticated;

-- Every grant is written out in these files. Supabase gives anon, authenticated and
-- service_role some privileges on every new table by default, truncate among
-- them, and RLS does not cover truncate. These lines turn that off.
-- scripts/check-grants.mjs checks that each command a policy allows is granted.
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;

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

-- Address names (#101, ADR 0004): what an Association, Organization or League
-- is called in an address. The database makes them when a row is created, and
-- changing the row's name or date later leaves them as they are. Only
-- change_address in 02_leagues_and_teams.sql changes one, and old_address there
-- keeps the old ones, which nothing else in the same place can get.

-- Associations sit at the top level of the address, so they can't have the
-- name of a page there. The first line is the pages the app has now, which
-- lib/associations/reserved-address-names.test.ts checks; the rest are kept
-- free for later.
create function private.reserved_address_names()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'associations', 'auth', 'leagues', 'profile', 'results',
    'about', 'admin', 'api', 'athletes', 'contact', 'help', 'login', 'new',
    'org', 'privacy', 'register', 'settings', 'sign-in', 'sign-up', 'support',
    'terms'
  ];
$$;

-- The first address name that isn't taken: the name, or the fallback when it
-- has no usable letters or digits, then a League's date, then a counter from
-- -2. At most 80 characters, like a Results slug; only the name is cut short.
create function private.free_address_name(
  name text,
  fallback text,
  taken text[],
  league_date date default null
)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  base text := coalesce(nullif(private.normalise_slug(name), ''), fallback);
  date_part text := coalesce('-' || to_char(league_date, 'YYYY-MM-DD'), '');
  ending text := date_part;
  candidate text;
  n integer := 1;
begin
  loop
    candidate := trim(both '-' from left(base, 80 - char_length(ending))) || ending;
    exit when candidate <> all (taken);
    n := n + 1;
    ending := date_part || '-' || n;
  end loop;
  return candidate;
end;
$$;

-- Always overwrites what the writer sent, so nobody can choose one for a new
-- row. security definer so it sees every name that is taken, also those RLS
-- hides.
create function private.set_address_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Two rows created at the same moment take turns, so the second one sees
  -- the first one's name.
  perform pg_advisory_xact_lock(hashtext('address_name'));

  case tg_table_name
    when 'association' then
      new.address_name := private.free_address_name(
        new.name, 'association',
        private.reserved_address_names()
          || array(select a.address_name from public.association a)
          || array(
            select past.address_name from public.old_address past
            where past.organization_id is null
          )
      );
    when 'organization' then
      new.address_name := private.free_address_name(
        new.name, 'organization',
        array(
          select o.address_name from public.organization o
          where o.association_id = new.association_id
          union all
          select past.address_name from public.old_address past
          where past.association_id = new.association_id
            and past.organization_id is not null and past.league_id is null
        )
      );
    when 'league' then
      new.address_name := private.free_address_name(
        new.name, 'league',
        array(
          select l.address_name from public.league l
          where l.organization_id = new.organization_id
          union all
          select past.address_name from public.old_address past
          where past.organization_id = new.organization_id
            and past.league_id is not null
        ),
        new.league_date
      );
  end case;
  return new;
end;
$$;

create type sport as enum ('biathlon', 'cross_country');

-- Associations (#10, #29). Its Organizations host its Leagues and have its
-- Members. Signing up creates an Association (see create_association below).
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
  -- Its part of an address, such as fictional-north. First made by
  -- association_set_address_name below, so the default is never stored.
  address_name text not null default '',
  -- The maintainer's two switches (#93), changed in the Supabase dashboard:
  -- the browser has no update grant here. league_results and featured_league
  -- read them. A hidden Association is never featured, whatever
  -- may_be_featured says. The app caches both answers for up to an hour.
  results_hidden boolean not null default false,
  may_be_featured boolean not null default false,
  constraint association_responsibility_check
    check ((responsibility_accepted_by is null) = (responsibility_accepted_at is null)),
  constraint association_address_name_key unique (address_name),
  constraint association_address_name_format
    check (address_name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(address_name) <= 80)
);

alter table association enable row level security;
grant select on association to authenticated;

create trigger association_set_address_name
  before insert on association
  for each row execute function private.set_address_name();

-- Organizations (#63). An Organization hosts Leagues and belongs to one
-- Association. Every Association gets one, made along with it
-- (association_create_organization below), and an Association Admin adds more
-- by inviting the first Admin of each (invite_first_admin in
-- 03_members_and_invitations.sql). Nobody can change or remove one.
create table organization (
  id integer primary key generated always as identity,
  association_id integer not null references association (id) on delete cascade,
  name text not null check (name <> ''),
  -- What a League's foreign key points at, so the two Associations agree.
  unique (id, association_id),
  -- Its part of an address, such as fictional-high. First made by
  -- organization_set_address_name below, so the default is never stored.
  address_name text not null default '',
  constraint organization_address_name_key unique (association_id, address_name),
  constraint organization_address_name_format
    check (address_name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(address_name) <= 80)
);

-- Two in one Association can't differ only in capitals. invite_first_admin
-- says so in words.
create unique index organization_name_idx on organization (association_id, lower(name));

alter table organization enable row level security;
grant select on organization to authenticated;

create trigger organization_set_address_name
  before insert on organization
  for each row execute function private.set_address_name();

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

-- Members (#95). A Member is a user who belongs to an Organization, and can
-- belong to several. The Organization Admin flag lives on the membership
-- rather than being a per-League Role, so someone can be Admin of only some of
-- them.
create table organization_member (
  organization_id integer not null references organization (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  is_admin boolean not null default false,
  primary key (organization_id, user_id)
);

alter table organization_member enable row level security;
grant select on organization_member to authenticated;

create index organization_member_user_idx on organization_member (user_id);

-- Association Admins (#97). The Role covers everything in every Organization
-- of the Association without being a Member there, so it isn't held on a
-- membership. Nobody writes this table directly: create_association adds the
-- creator, accept_invitation adds someone invited, and
-- remove_association_admin removes one.
create table association_admin (
  association_id integer not null references association (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (association_id, user_id)
);

alter table association_admin enable row level security;
grant select on association_admin to authenticated;

create index association_admin_user_idx on association_admin (user_id);

-- Whether the current user is an Association Admin of the Association. What
-- only they may do asks this: changing and deleting stored athletes, uploading
-- ages and setting the Swim folder.
create function private.is_association_admin(target_association_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.association_admin a
    where a.association_id = target_association_id
      and a.user_id = (select auth.uid())
  );
$$;

-- Whether the current user belongs to the Association, or with as_admin, is an
-- Admin in it of either kind: an Association Admin, who need not be a Member,
-- or an Organization Admin of any of its Organizations. Only for what the
-- Organizations share, such as athletes: what belongs to one of them asks
-- is_organization_member below. Role in GLOSSARY.md names the Roles.
create function private.is_association_member(target_association_id integer, as_admin boolean default false)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_association_admin(target_association_id)
    or exists (
      select 1
      from public.organization_member m
      join public.organization o on o.id = m.organization_id
      where o.association_id = target_association_id
        and m.user_id = (select auth.uid())
        and (m.is_admin or not as_admin)
    );
$$;

-- Whether the current user belongs to the Organization, or with as_admin, is
-- its Organization Admin. An Association Admin of its Association counts as
-- both, without being a Member there. An Admin of another Organization in the
-- Association doesn't (#98). False for an Organization that doesn't exist.
-- Role in GLOSSARY.md is the source of truth. associationsOf in
-- lib/associations/memberships.ts repeats this rule, and both are tested with
-- the same cases.
create function private.is_organization_member(target_organization_id integer, as_admin boolean default false)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization o
    where o.id = target_organization_id
      and private.is_association_admin(o.association_id)
  )
  or exists (
    select 1 from public.organization_member m
    where m.organization_id = target_organization_id
      and m.user_id = (select auth.uid())
      and (m.is_admin or not as_admin)
  );
$$;

-- Whether the current user may manage the Organization's Members, Invitations
-- and Default team: its Admins of either kind may. organizationTabs in
-- lib/associations/tabs.ts hides those tabs from everyone else.
create function private.can_manage_members(target_organization_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_organization_member(target_organization_id, as_admin => true);
$$;

-- An Organization's Members with their emails, for Admins to manage them and
-- build League teams from. Emails live in auth.users, which the API can't
-- read, so this is a security definer RPC that returns nothing to anyone who
-- can't manage those Members.
create function public.organization_members(target_organization_id integer)
returns table (user_id uuid, email text, is_admin boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, u.email::text, m.is_admin
  from public.organization_member m
  join auth.users u on u.id = m.user_id
  where m.organization_id = target_organization_id
    and private.can_manage_members(target_organization_id)
  order by u.email;
$$;

revoke execute on function public.organization_members(integer) from public, anon;
grant execute on function public.organization_members(integer) to authenticated;

-- Signing up creates an Association (#30): any signed-in user can create
-- one and becomes its only Association Admin and the only Organization Admin
-- of its Organization, once they choose its Sport and accept responsibility
-- for its athletes' personal information. The Organization is made by
-- association_create_organization in the same transaction. There are no insert
-- policies on association, association_admin or organization_member, so this
-- security definer RPC is the only way in, and it only ever adds the caller to
-- the Association it just made.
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

  insert into public.association_admin (association_id, user_id)
  values (new_id, (select auth.uid()));

  insert into public.organization_member (organization_id, user_id, is_admin)
  select o.id, (select auth.uid()), true
  from public.organization o
  where o.association_id = new_id;

  return new_id;
end;
$$;

revoke execute on function public.create_association(text, sport, boolean) from public, anon;
grant execute on function public.create_association(text, sport, boolean) to authenticated;

create policy "Members can read their associations"
  on association for select
  to authenticated
  using (private.is_association_member(id));

create policy "Members can read their associations' organizations"
  on organization for select
  to authenticated
  using (private.is_association_member(association_id));

create policy "Members can read their associations' Association Admins"
  on association_admin for select
  to authenticated
  using (private.is_association_member(association_id));

-- An Association Admin reads those of every Organization in the Association.
create policy "Members can read their organizations' memberships"
  on organization_member for select
  to authenticated
  using (
    organization_id in (
      select o.id from public.organization o
      where private.is_organization_member(o.id)
    )
  );

-- An Organization never loses its last Admin, though one that was just added
-- has none until its first accepts (#105): the database refuses to
-- demote or remove the only one, however the change is made. A Member
-- going because the Organization itself is being deleted is not a loss.
-- It can't see a change that isn't committed yet, so whatever demotes or
-- removes a Member has to lock the Organization first, as set_member_admin does.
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
    and not exists (select 1 from public.organization where id = old.organization_id)
  then
    return old;
  end if;
  if not exists (
    select 1 from public.organization_member m
    where m.organization_id = old.organization_id
      and m.user_id <> old.user_id
      and m.is_admin
  ) then
    raise exception 'An organization must keep at least one Admin' using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger organization_member_keep_last_admin
  before update or delete on organization_member
  for each row execute function private.keep_last_admin();

-- An Association never loses its last Association Admin (Association Admin in
-- GLOSSARY.md; LAST_ASSOCIATION_ADMIN in lib/associations/last-association-admin.ts
-- tells the user): the database refuses
-- to remove or replace the only one, however the change is made, including by
-- deleting their account. A Role going because the Association itself is being
-- deleted is not a loss. It locks the Association first, so that two removals
-- at the same moment take turns and the second one sees the first.
create function private.keep_last_association_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then
    if exists (select 1 from public.association_admin) then
      raise exception 'An association must keep at least one Association Admin'
        using errcode = '23514';
    end if;
    return null;
  end if;

  perform 1 from public.association a
  where a.id = old.association_id
  for no key update;
  if found and not exists (
    select 1 from public.association_admin a
    where a.association_id = old.association_id and a.user_id <> old.user_id
  ) then
    raise exception 'An association must keep at least one Association Admin'
      using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger association_admin_keep_last
  before update or delete on association_admin
  for each row execute function private.keep_last_association_admin();

create trigger association_admin_refuse_truncate
  before truncate on association_admin
  for each statement execute function private.keep_last_association_admin();
