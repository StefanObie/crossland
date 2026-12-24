-- Default teams, Invitations, and changing or removing Members.

-- Default teams (#33). An Association's standard League team, one row per
-- Role held by one Member. A new League's team starts as a copy of it
-- (copy_default_team, below), and after that the two aren't linked, so
-- changing either leaves the other alone. Nothing's access depends on it,
-- so unlike a League team it keeps no history: removing a Role deletes its
-- row.
create table default_team_member (
  association_id integer not null references association (id) on delete cascade,
  user_id uuid not null,
  role league_role not null,
  primary key (association_id, user_id, role)
);

alter table default_team_member enable row level security;
grant select, insert, delete on default_team_member to authenticated;

create index default_team_member_user_idx on default_team_member (user_id);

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

-- Only the Association's Members are on its Default team. Members belong to
-- its Organizations, so two triggers do what a foreign key can't: this one
-- refuses anyone else, after RLS has let the writer in, and locks the
-- membership so it can't be removed at the same moment. The next takes
-- someone off when they leave the last of its Organizations.
create function private.default_team_member_requires_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
  from public.organization_member m
  join public.organization o on o.id = m.organization_id
  where o.association_id = new.association_id and m.user_id = new.user_id
  for key share of m;
  if not found then
    raise exception 'Only a Member of the association can be on its Default team'
      using errcode = '23503';
  end if;
  return null;
end;
$$;

create trigger default_team_member_validate_member
  after insert on default_team_member
  for each row execute function private.default_team_member_requires_member();

create function private.leave_default_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.default_team_member d
  using public.organization o
  where o.id = old.organization_id
    and d.association_id = o.association_id
    and d.user_id = old.user_id
    and not exists (
      select 1
      from public.organization_member m
      join public.organization other on other.id = m.organization_id
      where other.association_id = o.association_id and m.user_id = old.user_id
    );
  return null;
end;
$$;

create trigger organization_member_leave_default_team
  after delete on organization_member
  for each row execute function private.leave_default_team();

-- A new League's team starts as a copy of its Association's Default team,
-- without anyone who isn't a Member of the Organization that hosts it.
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
  join public.organization_member m
    on m.organization_id = new.organization_id and m.user_id = d.user_id
  where d.association_id = new.association_id;
  return null;
end;
$$;

create trigger league_copy_default_team
  after insert on league
  for each row execute function private.copy_default_team();

-- Default team changes go to the Association's audit log, for the same
-- reasons as League team changes (private.audit_league_team_change).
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
    select 1
    from public.organization_member m
    join public.organization o on o.id = m.organization_id
    where o.association_id = target_association_id and m.user_id = inviter_id and m.is_admin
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
    from public.organization_member m
    join public.organization o on o.id = m.organization_id
    join auth.users u on u.id = m.user_id
    where o.association_id = target_association_id and lower(u.email) = normalized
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
  target_organization_id integer;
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

  -- The Association's only Organization. Strict, so with more than one this
  -- fails rather than choosing for the Admin.
  select o.id into strict target_organization_id
  from public.organization o
  where o.association_id = target.association_id;

  insert into public.organization_member (organization_id, user_id)
  values (target_organization_id, accepting_user)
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

-- Managing Members and Admins (#35, #95). An Admin makes another Member an
-- Admin, demotes an Admin, or removes a Member, in one Organization at a time.
-- Nobody writes organization_member directly; the functions below do, and
-- write each change to the Association's audit log.

-- Makes a Member an Admin, or demotes an Admin back to an ordinary Member.
-- Does nothing if they already are what was asked for. Demoting the last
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
end;
$$;

revoke execute on function public.set_member_admin(integer, uuid, boolean) from public, anon;
grant execute on function public.set_member_admin(integer, uuid, boolean) to authenticated;

-- Removes a Member from the Organization. Their entries on its Leagues'
-- teams are ended, so they lose access to every League it hosts, but keep
-- their place in any other Organization. leave_default_team takes them off
-- the Default team. Removing the last Admin is refused by keep_last_admin.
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
