-- Default teams, Invitations, and changing or removing Members.

-- Default teams (#33, #96). An Organization's standard League team, one row
-- per Role held by one Member. A new League's team starts as a copy of it
-- (copy_default_team, below), and after that the two aren't linked, so
-- changing either leaves the other alone. Nothing's access depends on it,
-- so unlike a League team it keeps no history: removing a Role deletes its
-- row. Only the Organization's Members are on it, and leaving the
-- Organization takes them off.
create table default_team_member (
  organization_id integer not null,
  user_id uuid not null,
  role league_role not null,
  primary key (organization_id, user_id, role),
  foreign key (organization_id, user_id)
    references organization_member (organization_id, user_id) on delete cascade
);

alter table default_team_member enable row level security;
grant select, insert, delete on default_team_member to authenticated;

create index default_team_member_user_idx on default_team_member (user_id);

-- Only Admins see or change the Default team. Changing a Role is adding or
-- removing a row, so there's no update.
create policy "Admins can read their organizations' default teams"
  on default_team_member for select
  to authenticated
  using (private.can_manage_members(organization_id));

create policy "Admins can add to default teams"
  on default_team_member for insert
  to authenticated
  with check (private.can_manage_members(organization_id));

create policy "Admins can remove from default teams"
  on default_team_member for delete
  to authenticated
  using (private.can_manage_members(organization_id));

revoke update, truncate on default_team_member from anon, authenticated;

-- A new League's team starts as a copy of the Default team of the
-- Organization that hosts it.
-- security definer so the copy doesn't depend on the creator's own access
-- to either team; the League insert itself is still checked by RLS. Each
-- copied entry is written to the League's audit log like any other team
-- change (private.audit_league_team_change).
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
  where d.organization_id = new.organization_id;
  return null;
end;
$$;

create trigger league_copy_default_team
  after insert on league
  for each row execute function private.copy_default_team();

-- Default team changes go to the Association's audit log, naming the
-- Organization, for the same reasons as League team changes
-- (private.audit_league_team_change).
create function private.audit_default_team_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed public.default_team_member;
  team_entry jsonb;
  team_association_id integer;
  actor text := coalesce((select auth.jwt() ->> 'email'), 'unknown');
begin
  if tg_op = 'INSERT' then
    changed := new;
  else
    changed := old;
  end if;
  select o.association_id into team_association_id
  from public.organization o where o.id = changed.organization_id;
  team_entry := jsonb_build_object(
    'user_id', changed.user_id,
    'email', (select email from auth.users where id = changed.user_id),
    'role', changed.role
  );

  if tg_op = 'INSERT' then
    insert into public.audit_log (association_id, organization_id, actor, entity, action, after)
    values (team_association_id, changed.organization_id, actor, 'default_team', 'add-role', team_entry);
  else
    insert into public.audit_log (association_id, organization_id, actor, entity, action, before)
    values (team_association_id, changed.organization_id, actor, 'default_team', 'remove-role', team_entry);
  end if;
  return null;
end;
$$;

create trigger default_team_member_audit
  after insert or delete on default_team_member
  for each row execute function private.audit_default_team_change();

-- Invitations (#34, #96). An Admin invites someone by email to become a Member
-- of an Organization, optionally with one Role on its Default team or on the
-- team of one League it hosts (league_id null means the Default team). The link in
-- the email carries a secret that is stored only as a hash: nobody can read
-- secret_hash through the API, Admins included, and Admins only see the
-- other columns. Sending, cancelling and accepting all go through the
-- functions below, never direct writes.
--
-- An Association Admin can also invite someone to become one (#100). That
-- Invitation has association_id instead of organization_id, names no league_role,
-- and makes nobody a Member. And they invite the first Admin of an Organization
-- they add (#105): as_first_admin makes the invitee its Organization Admin as well as
-- a Member. An Organization has at most one open one of those.
--
-- "Open" means neither accepted nor cancelled, expired or not. An email has
-- at most one open Invitation per Organization, and one to be Association
-- Admin per Association. Sending again replaces it. A pending Invitation is an
-- open one that hasn't expired.
--
-- league_id has no foreign key: a League that has since gone must not take
-- the Invitation with it, and accepting one skips the team entry instead.
create table invitation (
  id uuid primary key default gen_random_uuid(),
  organization_id integer references organization (id),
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
  -- Only for an Invitation to be Association Admin.
  association_id integer references association (id),
  -- Only for an Invitation to be an Organization's first Admin.
  as_first_admin boolean not null default false,
  check (league_id is null or role is not null),
  check (accepted_at is null or cancelled_at is null),
  constraint invitation_to_one_check
    check (num_nonnulls(organization_id, association_id) = 1),
  constraint invitation_association_role_check
    check (association_id is null or role is null),
  constraint invitation_as_first_admin_check
    check (not as_first_admin or (organization_id is not null and role is null))
);

alter table invitation enable row level security;

create unique index invitation_open_idx
  on invitation (organization_id, email)
  where accepted_at is null and cancelled_at is null;
create unique index invitation_open_association_idx
  on invitation (association_id, email)
  where accepted_at is null and cancelled_at is null;
create unique index invitation_open_first_admin_idx
  on invitation (organization_id)
  where as_first_admin and accepted_at is null and cancelled_at is null;
create unique index invitation_secret_hash_idx on invitation (secret_hash);

revoke all on invitation from anon, authenticated;
grant select (
  id, organization_id, email, role, league_id, invited_by, invited_by_email,
  created_at, expires_at, accepted_at, cancelled_at, association_id, as_first_admin
) on invitation to authenticated;
-- Only the Invitation link reads it with the secret key, to find an open
-- Invitation by its hash; everything else goes through the functions below.
grant select on invitation to service_role;

create policy "Admins can read their organizations' invitations"
  on invitation for select
  to authenticated
  using (
    private.can_manage_members(organization_id)
    or private.is_association_admin(association_id)
  );

-- What the audit log says about an Invitation, never its secret.
create function private.invitation_audit_entry(audited public.invitation)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
    when audited.association_id is not null then
      jsonb_build_object('email', audited.email, 'role', 'association_admin')
    when audited.as_first_admin then
      jsonb_build_object('email', audited.email, 'role', 'organization_admin')
    else
      jsonb_build_object('email', audited.email, 'role', audited.role, 'league_id', audited.league_id)
  end;
$$;

-- Sends an Invitation on behalf of inviter_id, or replaces the open one for
-- that email, also one to be the Organization's first Admin. It is to an
-- Organization, or with invited_association_id and no
-- target_organization_id, to be Association Admin. Only the app's server calls this, with the
-- service role: it makes the secret, emails it and passes only its hash.
-- The browser must never choose the secret, or it could invite any email
-- (another Association's Admin, say) and follow its own link to sign in
-- as them. An Admin of either kind may invite to an Organization, as in
-- private.can_manage_members, and only an Association Admin to the Association,
-- as in private.is_association_admin. Neither can be used here because the
-- server has no auth.uid().
create function public.send_invitation(
  target_organization_id integer,
  invitee_email text,
  invitee_role league_role,
  invitee_league_id integer,
  new_secret_hash text,
  inviter_id uuid,
  invited_association_id integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized text := lower(trim(coalesce(invitee_email, '')));
  sender_email text := coalesce((select u.email from auth.users u where u.id = inviter_id), 'unknown');
  target_association_id integer := coalesce(invited_association_id, (
    select o.association_id from public.organization o where o.id = target_organization_id
  ));
  inviter_is_association_admin boolean;
  existing public.invitation;
  sent public.invitation;
begin
  if num_nonnulls(target_organization_id, invited_association_id) <> 1 then
    raise exception 'An invitation is to one organization or one association' using errcode = '22023';
  end if;

  -- Takes turns with accepting one and with removing an Association Admin, so
  -- the checks below see who is one after the wait. See remove_association_admin.
  perform 1 from public.association a
  where a.id = invited_association_id
  for no key update;
  inviter_is_association_admin := exists (
    select 1 from public.association_admin a
    where a.association_id = target_association_id and a.user_id = inviter_id
  );

  if invited_association_id is not null and not inviter_is_association_admin then
    raise exception 'Only an Association Admin can invite Association Admins' using errcode = '42501';
  end if;
  if not inviter_is_association_admin and not exists (
    select 1 from public.organization_member m
    where m.organization_id = target_organization_id and m.user_id = inviter_id and m.is_admin
  ) then
    raise exception 'Only an Admin can invite Members' using errcode = '42501';
  end if;
  if normalized = '' or position('@' in normalized) = 0 then
    raise exception 'An invitation needs an email address' using errcode = '22023';
  end if;
  if coalesce(new_secret_hash, '') = '' then
    raise exception 'An invitation needs a secret' using errcode = '22023';
  end if;
  if invited_association_id is not null and invitee_role is not null then
    raise exception 'An Association Admin is invited without a team role' using errcode = '22023';
  end if;
  if invitee_league_id is not null and invitee_role is null then
    raise exception 'A league needs a role' using errcode = '22023';
  end if;
  if invitee_league_id is not null and not exists (
    select 1 from public.league l
    where l.id = invitee_league_id and l.organization_id = target_organization_id
  ) then
    raise exception 'That league does not exist' using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.organization_member m
    join auth.users u on u.id = m.user_id
    where m.organization_id = target_organization_id and lower(u.email) = normalized
  ) then
    raise exception '% is already a Member', normalized using errcode = '23505';
  end if;
  if exists (
    select 1
    from public.association_admin a
    join auth.users u on u.id = a.user_id
    where a.association_id = invited_association_id and lower(u.email) = normalized
  ) then
    raise exception '% is already an Association Admin', normalized using errcode = '23505';
  end if;

  select * into existing
  from public.invitation i
  where (i.organization_id = target_organization_id or i.association_id = invited_association_id)
    and i.email = normalized
    and i.accepted_at is null
    and i.cancelled_at is null
  for update;

  if found then
    update public.invitation
    set role = invitee_role,
        league_id = invitee_league_id,
        as_first_admin = false,
        secret_hash = new_secret_hash,
        invited_by = inviter_id,
        invited_by_email = sender_email,
        created_at = now(),
        expires_at = now() + interval '7 days'
    where id = existing.id
    returning * into sent;

    insert into public.audit_log (association_id, organization_id, actor, entity, action, before, after)
    values (
      target_association_id, target_organization_id, sender_email, 'invitation', 'invitation.replaced',
      private.invitation_audit_entry(existing), private.invitation_audit_entry(sent)
    );
  else
    insert into public.invitation (
      organization_id, association_id, email, role, league_id, secret_hash, invited_by, invited_by_email
    )
    values (
      target_organization_id, invited_association_id, normalized, invitee_role, invitee_league_id,
      new_secret_hash, inviter_id, sender_email
    )
    returning * into sent;

    insert into public.audit_log (association_id, organization_id, actor, entity, action, after)
    values (
      target_association_id, target_organization_id, sender_email, 'invitation', 'invitation.sent',
      private.invitation_audit_entry(sent)
    );
  end if;

  return sent.id;
end;
$$;

revoke execute on function public.send_invitation(integer, text, league_role, integer, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.send_invitation(integer, text, league_role, integer, text, uuid, integer) to service_role;

-- Invites the first Admin of an Organization (#105). With
-- new_organization_name, it adds that Organization to the Association first.
-- With target_organization_id, it is for one that has no Admin yet
-- (organizationsWithoutAdmin in lib/invitations/pending.ts finds those), and
-- replaces the open Invitation for it, whatever its email. When the email is the
-- caller's own, they become its Admin at once and no Invitation is made.
--
-- Returns whether an Invitation has to be emailed. The app's server calls this
-- twice: with check_only, which changes nothing, then without it once the email
-- is sent. So when the email can't be sent nothing is created, and the
-- Invitation before it still works. Only the server may call it, for the reason
-- given at send_invitation.
create function public.invite_first_admin(
  target_association_id integer,
  target_organization_id integer,
  new_organization_name text,
  invitee_email text,
  new_secret_hash text,
  inviter_id uuid,
  check_only boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized text := lower(trim(coalesce(invitee_email, '')));
  new_name text := trim(coalesce(new_organization_name, ''));
  inviter_email text := (select u.email from auth.users u where u.id = inviter_id);
  for_self boolean := coalesce(normalized = lower(inviter_email), false);
  organization_name text;
  same_name text;
  replaced public.invitation;
  sent public.invitation;
begin
  -- The locks come before the checks, so those see what is true after the
  -- wait: first the one set_address_name and change_address take, then the
  -- Association's, as in remove_association_admin, then the Organization's, as
  -- in set_member_admin.
  perform pg_advisory_xact_lock(hashtext('address_name'));
  perform 1 from public.association a
  where a.id = target_association_id
  for no key update;

  if not exists (
    select 1 from public.association_admin a
    where a.association_id = target_association_id and a.user_id = inviter_id
  ) then
    raise exception 'Only an Association Admin can add an organization' using errcode = '42501';
  end if;
  if target_organization_id is not null and new_organization_name is not null then
    raise exception 'Name a new organization or choose one, not both' using errcode = '22023';
  end if;

  if target_organization_id is null then
    if new_name = '' then
      raise exception 'An organization needs a name' using errcode = '22023';
    end if;
    select o.name into same_name
    from public.organization o
    where o.association_id = target_association_id and lower(o.name) = lower(new_name);
    if found then
      raise exception 'This association already has an organization called %', same_name
        using errcode = '23505';
    end if;
  else
    select o.name into organization_name
    from public.organization o
    where o.id = target_organization_id and o.association_id = target_association_id
    for no key update;
    if not found then
      raise exception 'No such organization' using errcode = 'P0002';
    end if;
    -- Waits for someone who is accepting one of these right now, who is its
    -- Admin after that.
    perform 1 from public.invitation i
    where i.organization_id = target_organization_id
      and i.accepted_at is null
      and i.cancelled_at is null
    for update;
    if exists (
      select 1 from public.organization_member m
      where m.organization_id = target_organization_id and m.is_admin
    ) then
      raise exception '% already has an Admin', organization_name using errcode = '23505';
    end if;
    if not for_self and exists (
      select 1
      from public.organization_member m
      join auth.users u on u.id = m.user_id
      where m.organization_id = target_organization_id and lower(u.email) = normalized
    ) then
      raise exception '% is already a Member there, so make them an Admin on its Members tab', normalized
        using errcode = '23505';
    end if;
  end if;

  if normalized = '' or position('@' in normalized) = 0 then
    raise exception 'An invitation needs an email address' using errcode = '22023';
  end if;
  if trim(coalesce(new_secret_hash, '')) = '' then
    raise exception 'An invitation needs a secret' using errcode = '22023';
  end if;
  if check_only then
    return not for_self;
  end if;

  if target_organization_id is null then
    insert into public.organization (association_id, name)
    values (target_association_id, new_name)
    returning id into target_organization_id;

    insert into public.audit_log (association_id, organization_id, actor, entity, action, after)
    values (
      target_association_id, target_organization_id, inviter_email, 'organization', 'organization.added',
      jsonb_build_object('name', new_name)
    );
  end if;

  -- An ordinary one to the same email goes too, since an email has at most one
  -- open Invitation per Organization.
  for replaced in
    update public.invitation i
    set cancelled_at = now()
    where i.organization_id = target_organization_id
      and (i.as_first_admin or i.email = normalized)
      and i.accepted_at is null
      and i.cancelled_at is null
    returning i.*
  loop
    insert into public.audit_log (association_id, organization_id, actor, entity, action, before)
    values (
      target_association_id, target_organization_id, inviter_email, 'invitation', 'invitation.cancelled',
      private.invitation_audit_entry(replaced)
    );
  end loop;

  if for_self then
    insert into public.organization_member (organization_id, user_id, is_admin)
    values (target_organization_id, inviter_id, true)
    on conflict (organization_id, user_id) do update set is_admin = true;

    insert into public.audit_log (association_id, organization_id, actor, entity, action, after)
    values (
      target_association_id, target_organization_id, inviter_email, 'member', 'member.made-admin',
      jsonb_build_object('user_id', inviter_id, 'email', inviter_email, 'is_admin', true)
    );
    return false;
  end if;

  insert into public.invitation (
    organization_id, email, as_first_admin, secret_hash, invited_by, invited_by_email
  )
  values (
    target_organization_id, normalized, true, new_secret_hash, inviter_id, inviter_email
  )
  returning * into sent;

  insert into public.audit_log (association_id, organization_id, actor, entity, action, after)
  values (
    target_association_id, target_organization_id, inviter_email, 'invitation', 'invitation.sent',
    private.invitation_audit_entry(sent)
  );
  return true;
end;
$$;

revoke execute on function public.invite_first_admin(integer, integer, text, text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.invite_first_admin(integer, integer, text, text, text, uuid, boolean) to service_role;

-- Cancels a pending Invitation. Anything else, including another
-- Organization's or Association's, is reported the same way as one that doesn't exist.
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
    and (
      private.can_manage_members(i.organization_id)
      or private.is_association_admin(i.association_id)
    )
    and i.accepted_at is null
    and i.cancelled_at is null
    and i.expires_at > now()
  for update;

  if not found then
    raise exception 'No such pending invitation' using errcode = 'P0002';
  end if;

  update public.invitation set cancelled_at = now() where id = target.id;

  insert into public.audit_log (association_id, organization_id, actor, entity, action, before)
  values (
    coalesce(
      target.association_id,
      (select o.association_id from public.organization o where o.id = target.organization_id)
    ),
    target.organization_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'invitation', 'invitation.cancelled',
    private.invitation_audit_entry(target)
  );
end;
$$;

revoke execute on function public.cancel_invitation(uuid) from public, anon;
grant execute on function public.cancel_invitation(uuid) to authenticated;

-- Accepts the Invitation behind a link's secret for a user whose email it
-- names, and uses the Invitation up. One to an Organization makes them a
-- Member of it, and its Admin if it says so, and adds the team entry if any
-- (skipped if the League has since gone). One to be Association Admin gives that Role and makes them a Member
-- of nothing. Only the app's server calls this, with the service role, after it has worked out which user the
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
  target_association_id integer;
  applied_league_id integer;
begin
  -- One to be Association Admin locks the Association before the Invitation,
  -- in the same order as send_invitation and remove_association_admin.
  perform 1 from public.association a
  where a.id = (
    select i.association_id from public.invitation i where i.secret_hash = secret_hash_in
  )
  for no key update;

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

  if target.association_id is not null then
    insert into public.association_admin (association_id, user_id)
    values (target.association_id, accepting_user)
    on conflict do nothing;

    insert into public.audit_log (association_id, actor, entity, action, after)
    values (
      target.association_id, user_email, 'invitation', 'invitation.accepted',
      private.invitation_audit_entry(target)
    );

    return query select target.association_id, null::public.league_role, null::integer;
    return;
  end if;

  select o.association_id into target_association_id
  from public.organization o
  where o.id = target.organization_id;

  insert into public.organization_member (organization_id, user_id, is_admin)
  values (target.organization_id, accepting_user, target.as_first_admin)
  on conflict (organization_id, user_id) do update
    set is_admin = true
    where excluded.is_admin;

  if target.role is not null and target.league_id is null then
    insert into public.default_team_member (organization_id, user_id, role)
    values (target.organization_id, accepting_user, target.role)
    on conflict do nothing;
  elsif target.role is not null and exists (
    select 1 from public.league l
    where l.id = target.league_id and l.organization_id = target.organization_id
  ) then
    insert into public.league_team_member (league_id, user_id, role)
    values (target.league_id, accepting_user, target.role)
    on conflict (league_id, user_id, role) where ended_at is null do nothing;
    applied_league_id := target.league_id;
  end if;

  insert into public.audit_log (association_id, organization_id, actor, entity, action, after)
  values (
    target_association_id, target.organization_id, user_email, 'invitation', 'invitation.accepted',
    private.invitation_audit_entry(target)
      || jsonb_build_object('league_team_entry_added', applied_league_id is not null)
  );

  return query select
    target_association_id,
    target.role,
    applied_league_id;
end;
$$;

revoke execute on function public.accept_invitation(text, uuid) from public, anon, authenticated;
grant execute on function public.accept_invitation(text, uuid) to service_role;

-- The Organizations and Associations that have a pending Invitation for the
-- signed-in user's email, both named in organization_name, so a user who signs
-- in before following the link isn't sent to create an Association of their
-- own. Invitations are otherwise readable only by Admins.
create function public.my_pending_invitations()
returns table (organization_name text, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(o.name, a.name), i.expires_at
  from public.invitation i
  left join public.organization o on o.id = i.organization_id
  left join public.association a on a.id = i.association_id
  where i.email = lower((select auth.jwt() ->> 'email'))
    and i.accepted_at is null
    and i.cancelled_at is null
    and i.expires_at > now()
  order by i.expires_at;
$$;

revoke execute on function public.my_pending_invitations() from public, anon;
grant execute on function public.my_pending_invitations() to authenticated;

-- Managing Members and Admins (#35, #95). An Admin makes another Member an
-- Admin, demotes an Admin, or removes a Member, in one Organization at a time.
-- Nobody writes organization_member directly; the functions below do, and
-- write each change to the Association's audit log.
--
-- Both start by locking the Organization, so that two of these changes take
-- turns. Otherwise two Admins who demote each other at the same moment both go
-- through, because keep_last_admin still sees the other one as Admin. The lock
-- comes before the check of the caller, so that check sees what they may do
-- after the wait, not before it. It is "no key update" because rows that refer
-- to the Organization, such as a new League, don't have to wait for it.

-- Makes a Member an Admin, or demotes an Admin back to an ordinary Member.
-- Does nothing if they already are what was asked for. Once there is an Admin,
-- nobody is still invited to be the first one, so that Invitation is cancelled. Demoting the last
-- Admin is refused by keep_last_admin.
create function public.set_member_admin(target_organization_id integer, member_user_id uuid, make_admin boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.organization_member;
  member_email text;
begin
  perform 1 from public.organization o
  where o.id = target_organization_id
  for no key update;

  if not private.can_manage_members(target_organization_id) then
    raise exception 'Only an Admin can manage Members' using errcode = '42501';
  end if;

  select * into target
  from public.organization_member m
  where m.organization_id = target_organization_id and m.user_id = member_user_id
  for update;
  if not found then
    raise exception 'No such Member' using errcode = 'P0002';
  end if;
  if target.is_admin = make_admin then
    return;
  end if;

  update public.organization_member
  set is_admin = make_admin
  where organization_id = target_organization_id and user_id = member_user_id;

  select u.email into member_email from auth.users u where u.id = member_user_id;
  insert into public.audit_log (association_id, organization_id, actor, entity, action, before, after)
  values (
    (select o.association_id from public.organization o where o.id = target_organization_id),
    target_organization_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'member',
    case when make_admin then 'member.made-admin' else 'member.demoted' end,
    jsonb_build_object('user_id', member_user_id, 'email', member_email, 'is_admin', target.is_admin),
    jsonb_build_object('user_id', member_user_id, 'email', member_email, 'is_admin', make_admin)
  );

  if make_admin then
    with cancelled as (
      update public.invitation i
      set cancelled_at = now()
      where i.organization_id = target_organization_id
        and i.as_first_admin
        and i.accepted_at is null
        and i.cancelled_at is null
      returning private.invitation_audit_entry(i) as entry
    )
    insert into public.audit_log (association_id, organization_id, actor, entity, action, before)
    select
      (select o.association_id from public.organization o where o.id = target_organization_id),
      target_organization_id,
      coalesce((select auth.jwt() ->> 'email'), 'unknown'),
      'invitation', 'invitation.cancelled', c.entry
    from cancelled c;
  end if;
end;
$$;

revoke execute on function public.set_member_admin(integer, uuid, boolean) from public, anon;
grant execute on function public.set_member_admin(integer, uuid, boolean) to authenticated;

-- Removes a Member from the Organization. Their entries on its Leagues'
-- teams are ended, so they lose access to every League it hosts, but keep
-- their place in any other Organization. The foreign key of
-- default_team_member takes them off its Default team. Removing the last
-- Admin is refused by keep_last_admin.
create function public.remove_member(target_organization_id integer, member_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.organization_member;
  member_email text;
begin
  perform 1 from public.organization o
  where o.id = target_organization_id
  for no key update;

  if not private.can_manage_members(target_organization_id) then
    raise exception 'Only an Admin can manage Members' using errcode = '42501';
  end if;

  select * into target
  from public.organization_member m
  where m.organization_id = target_organization_id and m.user_id = member_user_id
  for update;
  if not found then
    raise exception 'No such Member' using errcode = 'P0002';
  end if;

  update public.league_team_member t
  set ended_at = now()
  from public.league l
  where l.id = t.league_id
    and l.organization_id = target_organization_id
    and t.user_id = member_user_id
    and t.ended_at is null;

  delete from public.organization_member
  where organization_id = target_organization_id and user_id = member_user_id;

  select u.email into member_email from auth.users u where u.id = member_user_id;
  insert into public.audit_log (association_id, organization_id, actor, entity, action, before)
  values (
    (select o.association_id from public.organization o where o.id = target_organization_id),
    target_organization_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'member',
    'member.removed',
    jsonb_build_object('user_id', member_user_id, 'email', member_email, 'is_admin', target.is_admin)
  );
end;
$$;

revoke execute on function public.remove_member(integer, uuid) from public, anon;
grant execute on function public.remove_member(integer, uuid) to authenticated;

-- Managing Association Admins (#100). Accepting an Invitation, above, is how
-- someone becomes one.

-- An Association's Association Admins with their emails, for each other to
-- manage. Returns nothing to anyone else. A security definer RPC for the same
-- reason as organization_members.
create function public.association_admins(target_association_id integer)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.user_id, u.email::text
  from public.association_admin a
  join auth.users u on u.id = a.user_id
  where a.association_id = target_association_id
    and private.is_association_admin(target_association_id)
  order by u.email;
$$;

revoke execute on function public.association_admins(integer) from public, anon;
grant execute on function public.association_admins(integer) to authenticated;

-- Takes the Association Admin Role from someone, who stays a Member of every
-- Organization they are one of, with their teams. They may be the caller. The
-- open Invitations they sent to be Association Admin, or the first Admin of one
-- of its Organizations, are cancelled, or they could come back through one sent
-- to another email of their own. Like
-- remove_member, it locks before it checks the caller, so two Association
-- Admins who remove each other take turns. Removing the last one is refused by
-- keep_last_association_admin.
create function public.remove_association_admin(target_association_id integer, removed_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.association a
  where a.id = target_association_id
  for no key update;

  if not private.is_association_admin(target_association_id) then
    raise exception 'Only an Association Admin can remove Association Admins' using errcode = '42501';
  end if;

  delete from public.association_admin
  where association_id = target_association_id and user_id = removed_user_id;
  if not found then
    raise exception 'No such Association Admin' using errcode = 'P0002';
  end if;

  insert into public.audit_log (association_id, actor, entity, action, before)
  values (
    target_association_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'association_admin',
    'association_admin.removed',
    jsonb_build_object(
      'user_id', removed_user_id,
      'email', (select u.email from auth.users u where u.id = removed_user_id)
    )
  );

  with cancelled as (
    update public.invitation i
    set cancelled_at = now()
    where (
        i.association_id = target_association_id
        or (i.as_first_admin and i.organization_id in (
          select o.id from public.organization o where o.association_id = target_association_id
        ))
      )
      and i.invited_by = removed_user_id
      and i.accepted_at is null
      and i.cancelled_at is null
    returning i.organization_id, private.invitation_audit_entry(i) as entry
  )
  insert into public.audit_log (association_id, organization_id, actor, entity, action, before)
  select
    target_association_id,
    c.organization_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'invitation', 'invitation.cancelled', c.entry
  from cancelled c;
end;
$$;

revoke execute on function public.remove_association_admin(integer, uuid) from public, anon;
grant execute on function public.remove_association_admin(integer, uuid) to authenticated;
