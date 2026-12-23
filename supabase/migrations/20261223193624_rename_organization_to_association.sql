-- Rename Organization to Association (#52). What the code called an
-- Organization is the top level, which GLOSSARY.md calls the Association, so
-- that "Organization" is free for the new level below it. Only names change.
-- Written by hand as renames, so every row stays where it is. Old audit_log
-- rows keep the words they were written with.

-- Tables and columns.

alter table public.organization rename to association;
alter table public.organization_member rename to association_member;
alter sequence public.organization_id_seq rename to association_id_seq;

alter table public.association_member rename column organization_id to association_id;
alter table public.athlete rename column organization_id to association_id;
alter table public.league rename column organization_id to association_id;
alter table public.league_team_member rename column organization_id to association_id;
alter table public.default_team_member rename column organization_id to association_id;
alter table public.entry rename column organization_id to association_id;
alter table public.position_capture rename column organization_id to association_id;
alter table public.run_result rename column organization_id to association_id;
alter table public.audit_log rename column organization_id to association_id;
alter table public.swim_result rename column organization_id to association_id;
alter table public.swim_folder rename column organization_id to association_id;
alter table public.invitation rename column organization_id to association_id;

-- Constraints and indexes.

alter table public.association
  rename constraint organization_pkey
  to association_pkey;
alter table public.association
  rename constraint organization_name_check
  to association_name_check;
alter table public.association_member
  rename constraint organization_member_pkey
  to association_member_pkey;
alter table public.association_member
  rename constraint organization_member_organization_id_fkey
  to association_member_association_id_fkey;
alter table public.association_member
  rename constraint organization_member_user_id_fkey
  to association_member_user_id_fkey;
alter table public.athlete
  rename constraint athlete_organization_id_fkey
  to athlete_association_id_fkey;
alter table public.league
  rename constraint league_organization_id_fkey
  to league_association_id_fkey;
alter table public.audit_log
  rename constraint audit_log_organization_id_fkey
  to audit_log_association_id_fkey;
alter table public.invitation
  rename constraint invitation_organization_id_fkey
  to invitation_association_id_fkey;
alter table public.swim_folder
  rename constraint swim_folder_organization_id_fkey
  to swim_folder_association_id_fkey;
alter table public.default_team_member
  rename constraint default_team_member_organization_id_user_id_fkey
  to default_team_member_association_id_user_id_fkey;
alter table public.entry
  rename constraint entry_organization_id_athlete_no_fkey
  to entry_association_id_athlete_no_fkey;
alter table public.position_capture
  rename constraint position_capture_organization_id_athlete_no_fkey
  to position_capture_association_id_athlete_no_fkey;
alter table public.run_result
  rename constraint run_result_organization_id_athlete_no_fkey
  to run_result_association_id_athlete_no_fkey;
alter table public.swim_result
  rename constraint swim_result_organization_id_athlete_no_fkey
  to swim_result_association_id_athlete_no_fkey;

alter index public.organization_member_user_idx rename to association_member_user_idx;
alter index public.league_organization_idx rename to league_association_idx;
alter index public.audit_log_organization_idx rename to audit_log_association_idx;

-- Triggers and the functions they run.

alter function private.league_organization_is_fixed() rename to league_association_is_fixed;
alter function private.set_organization_from_league() rename to set_association_from_league;

alter trigger league_organization_is_fixed on public.league
  rename to league_association_is_fixed;
alter trigger organization_member_keep_last_admin on public.association_member
  rename to association_member_keep_last_admin;
alter trigger league_team_member_set_organization on public.league_team_member
  rename to league_team_member_set_association;
alter trigger entry_set_organization on public.entry
  rename to entry_set_association;
alter trigger position_capture_set_organization on public.position_capture
  rename to position_capture_set_association;
alter trigger run_result_set_organization on public.run_result
  rename to run_result_set_association;
alter trigger swim_result_set_organization on public.swim_result
  rename to swim_result_set_association;

-- The access helpers. Every policy that uses one moves to the new function
-- before the old one is dropped, because a parameter can't be renamed in place.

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

alter policy "Team members can read their organizations' athletes" on public.athlete
  using (private.has_association_role(association_id));

alter policy "Officials can add athletes" on public.athlete
  with check (private.has_association_role(association_id, 'official'));

alter policy "Officials can update athletes" on public.athlete
  using (private.has_association_role(association_id, 'official'))
  with check (private.has_association_role(association_id, 'official'));

alter policy "Officials can delete athletes" on public.athlete
  using (private.has_association_role(association_id, 'official'));

alter policy "Members can read their organizations" on public.association
  using (private.is_association_member(id));

alter policy "Members can read their organizations' memberships" on public.association_member
  using (private.is_association_member(association_id));

alter policy "Team members can read their leagues" on public.league
  using (
    private.is_association_member(association_id, as_admin => true)
    or private.has_league_role(id)
  );

alter policy "Admins can create leagues" on public.league
  with check (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can update leagues" on public.league
  using (private.is_association_member(association_id, as_admin => true))
  with check (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can delete leagues" on public.league
  using (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can add to league teams" on public.league_team_member
  with check (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can end league team entries" on public.league_team_member
  using (private.is_association_member(association_id, as_admin => true))
  with check (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can read their organizations' default teams" on public.default_team_member
  using (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can add to default teams" on public.default_team_member
  with check (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can remove from default teams" on public.default_team_member
  using (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can read their organizations' audit log" on public.audit_log
  using (private.is_association_member(association_id, as_admin => true));

alter policy "Officials can read their organization's swim folder" on public.swim_folder
  using (private.has_association_role(association_id, 'official'));

alter policy "Admins can set their organization's swim folder" on public.swim_folder
  with check (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can change their organization's swim folder" on public.swim_folder
  using (private.is_association_member(association_id, as_admin => true))
  with check (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can remove their organization's swim folder" on public.swim_folder
  using (private.is_association_member(association_id, as_admin => true));

alter policy "Admins can read their organizations' invitations" on public.invitation
  using (private.is_association_member(association_id, as_admin => true));

drop function private.has_org_role(integer, public.league_role);
drop function private.is_org_member(integer, boolean);

-- Policies named after the Organization.

alter policy "Team members can read their organizations' athletes" on public.athlete
  rename to "Team members can read their associations' athletes";
alter policy "Members can read their organizations" on public.association
  rename to "Members can read their associations";
alter policy "Members can read their organizations' memberships" on public.association_member
  rename to "Members can read their associations' memberships";
alter policy "Admins can read their organizations' default teams" on public.default_team_member
  rename to "Admins can read their associations' default teams";
alter policy "Admins can read their organizations' audit log" on public.audit_log
  rename to "Admins can read their associations' audit log";
alter policy "Officials can read their organization's swim folder" on public.swim_folder
  rename to "Officials can read their association's swim folder";
alter policy "Admins can set their organization's swim folder" on public.swim_folder
  rename to "Admins can set their association's swim folder";
alter policy "Admins can change their organization's swim folder" on public.swim_folder
  rename to "Admins can change their association's swim folder";
alter policy "Admins can remove their organization's swim folder" on public.swim_folder
  rename to "Admins can remove their association's swim folder";
alter policy "Admins can read their organizations' invitations" on public.invitation
  rename to "Admins can read their associations' invitations";

-- Functions whose name, parameters or returned columns said "organization".
-- They can only be dropped and made again, which also drops their grants.

drop function public.organization_members(integer);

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

drop function public.create_organization(text);

create function public.create_association(association_name text)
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

  insert into public.association (name)
  values (trim(association_name))
  returning id into new_id;

  insert into public.association_member (association_id, user_id, is_admin)
  values (new_id, (select auth.uid()), true);

  return new_id;
end;
$$;

revoke execute on function public.create_association(text) from public, anon;
grant execute on function public.create_association(text) to authenticated;

drop function public.latest_age_groups(integer, integer[]);

create function public.latest_age_groups(target_association_id integer, athlete_nos integer[])
returns table (athlete_no integer, age_group_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (e.athlete_no) e.athlete_no, e.age_group_code
  from public.entry e
  join public.league l on l.id = e.league_id
  where e.association_id = target_association_id
    and e.athlete_no = any (athlete_nos)
    and private.has_association_role(target_association_id)
  order by e.athlete_no, l.league_date desc, l.id desc;
$$;

revoke execute on function public.latest_age_groups(integer, integer[]) from public, anon;
grant execute on function public.latest_age_groups(integer, integer[]) to authenticated;

drop function public.send_invitation(integer, text, public.league_role, integer, text, uuid);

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

drop function public.accept_invitation(text, uuid);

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

drop function public.my_pending_invitations();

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

drop function public.set_member_admin(integer, uuid, boolean);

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

drop function public.remove_member(integer, uuid);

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

drop function private.default_results_slug(integer, text);

create function private.default_results_slug(target_association_id integer, league_name text)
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
  select private.normalise_slug(a.name || ' ' || league_name) into base
  from public.association a where a.id = target_association_id;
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

drop function public.correct_athlete_age(integer, integer, integer);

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

drop function public.featured_league();

create function public.featured_league()
returns table (name text, association_name text, league_date date, results_slug text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.name, a.name, l.league_date, l.results_slug
  from public.league l
  join public.association a on a.id = l.association_id
  where l.visibility = 'public'
    and l.league_date <= (now() at time zone 'Africa/Johannesburg')::date
  order by l.league_date desc, l.id desc
  limit 1;
$$;

revoke execute on function public.featured_league() from public;
grant execute on function public.featured_league() to anon, authenticated;

drop function public.save_athlete_ages(integer, integer, jsonb);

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

-- Functions where only the body changes.

create or replace function private.league_association_is_fixed()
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

create or replace function private.set_association_from_league()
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

create or replace function private.has_league_role(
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

create or replace function private.copy_default_team()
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

create or replace function private.audit_default_team_change()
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

create or replace function public.check_in_late_entry(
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
  age_group text;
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

  select g.age_group_code into age_group
  from public.latest_age_groups(target_association_id, array[target_athlete_no]) g;
  if age_group is null then
    raise exception '#% has no earlier entry to take an age group from. Ask an Official to add them.', target_athlete_no
      using errcode = '22023';
  end if;

  insert into public.entry (league_id, athlete_no, run_heat, age_group_code)
  values (target_league_id, target_athlete_no, target_run_heat, age_group);

  insert into public.call_room_check_in (league_id, athlete_no, run_heat)
  values (target_league_id, target_athlete_no, target_run_heat);
end;
$$;

create or replace function public.cancel_invitation(invitation_id uuid)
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

create or replace function private.keep_last_admin()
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

create or replace function private.league_team_member_requires_member()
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

create or replace function private.set_default_results_slug()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.visibility = 'public' and new.results_slug is null then
    new.results_slug := private.default_results_slug(new.association_id, new.name);
  end if;
  return new;
end;
$$;

create or replace function private.published_times(target_league_id integer)
returns table (
  athlete_no integer,
  full_name text,
  gender public.gender,
  age_group_code text,
  run_time text,
  swim_time text,
  bonus_points numeric,
  missing_age boolean
)
language sql
stable
set search_path = ''
as $$
  select e.athlete_no, a.full_name, a.gender, e.age_group_code,
    run.run_time, swim.swim_time, bonus.bonus_points,
    coalesce(bonus.missing_age, false)
  from public.entry e
  join public.athlete a
    on a.association_id = e.association_id and a.athlete_no = e.athlete_no
  left join lateral (
    select rr.run_time
    from public.run_result rr
    join public.league_race r
      on r.league_id = rr.league_id and r.run_heat = rr.run_heat
    where rr.league_id = e.league_id
      and rr.athlete_no = e.athlete_no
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
      and sr.athlete_no = e.athlete_no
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
      and p.age_group_code = e.age_group_code
      and p.effective_from = (
        select max(p2.effective_from) from public.points_table p2
        where p2.effective_from <= l.league_date
      )
  ) bonus on true
  where e.league_id = target_league_id;
$$;

create or replace function public.league_results(slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'league_id', l.id,
    'name', l.name,
    'association_name', a.name,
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
          'age_group_code', t.age_group_code,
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
  join public.association a on a.id = l.association_id
  where l.results_slug = slug and l.visibility <> 'private';
$$;

create or replace function public.set_late_entry_age(target_league_id integer, target_athlete_no integer, age integer)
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
