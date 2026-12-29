SET local check_function_bodies = off;

ALTER TABLE "public"."organization"
  DROP CONSTRAINT "organization_association_id_name_key";

ALTER TABLE "public"."invitation"
  ADD COLUMN "as_first_admin" boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION private.invitation_audit_entry (
  audited public.invitation
)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SET search_path TO ''
  AS $function$
  select case
    when audited.association_id is not null then
      jsonb_build_object('email', audited.email, 'role', 'association_admin')
    when audited.as_first_admin then
      jsonb_build_object('email', audited.email, 'role', 'organization_admin')
    else
      jsonb_build_object('email', audited.email, 'role', audited.role, 'league_id', audited.league_id)
  end;
$function$;

CREATE OR REPLACE FUNCTION public.accept_invitation (
  secret_hash_in text,
  accepting_user uuid
)
  RETURNS TABLE (
    landing_association_id integer,
    landing_role           public.league_role,
    landing_league_id      integer
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.invite_first_admin (
  target_association_id  integer,
  target_organization_id integer,
  new_organization_name  text,
  invitee_email          text,
  new_secret_hash        text,
  inviter_id             uuid,
  check_only             boolean DEFAULT false
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

REVOKE ALL ON FUNCTION "public"."invite_first_admin"(integer, integer, text, text, text, uuid, boolean) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.remove_association_admin (
  target_association_id integer,
  removed_user_id       uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.send_invitation (
  target_organization_id integer,
  invitee_email          text,
  invitee_role           public.league_role,
  invitee_league_id      integer,
  new_secret_hash        text,
  inviter_id             uuid,
  invited_association_id integer            DEFAULT NULL::integer
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.set_member_admin (
  target_organization_id integer,
  member_user_id         uuid,
  make_admin             boolean
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

ALTER TABLE "public"."invitation"
  ADD CONSTRAINT "invitation_as_first_admin_check" CHECK (((NOT as_first_admin) OR ((organization_id IS NOT NULL) AND (role IS NULL))));

CREATE UNIQUE INDEX invitation_open_first_admin_idx ON public.invitation USING btree (organization_id)
  WHERE (as_first_admin AND (accepted_at IS NULL) AND (cancelled_at IS NULL));

CREATE UNIQUE INDEX organization_name_idx ON public.organization USING btree (association_id, lower(name));

REVOKE ALL ON FUNCTION "public"."invite_first_admin"(integer, integer, text, text, text, uuid, boolean) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."invite_first_admin"(integer, integer, text, text, text, uuid, boolean) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."invite_first_admin"(integer, integer, text, text, text, uuid, boolean) TO "service_role";

REVOKE ALL ("as_first_admin") ON TABLE "public"."invitation" FROM "authenticated";

GRANT SELECT ("as_first_admin") ON TABLE "public"."invitation" TO "authenticated";
