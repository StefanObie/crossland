-- Invitations to be Association Admin, and listing and removing Association
-- Admins (#100).

SET local check_function_bodies = off;

DROP POLICY "Admins can read their associations' invitations" ON "public"."invitation";

DROP FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid);

ALTER TABLE "public"."invitation"
  ADD COLUMN "association_id" integer;

ALTER TABLE "public"."invitation"
  ALTER COLUMN "organization_id" DROP NOT NULL;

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

  insert into public.organization_member (organization_id, user_id)
  values (target.organization_id, accepting_user)
  on conflict do nothing;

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

CREATE OR REPLACE FUNCTION public.association_admins (
  target_association_id integer
)
  RETURNS TABLE (
    user_id uuid,
    email   text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select a.user_id, u.email::text
  from public.association_admin a
  join auth.users u on u.id = a.user_id
  where a.association_id = target_association_id
    and private.is_association_admin(target_association_id)
  order by u.email;
$function$;

REVOKE ALL ON FUNCTION "public"."association_admins"(integer) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.cancel_invitation (
  invitation_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.my_pending_invitations()
  RETURNS TABLE (
    organization_name text,
    expires_at        timestamp with time zone
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select coalesce(o.name, a.name), i.expires_at
  from public.invitation i
  left join public.organization o on o.id = i.organization_id
  left join public.association a on a.id = i.association_id
  where i.email = lower((select auth.jwt() ->> 'email'))
    and i.accepted_at is null
    and i.cancelled_at is null
    and i.expires_at > now()
  order by i.expires_at;
$function$;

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
    where i.association_id = target_association_id
      and i.invited_by = removed_user_id
      and i.accepted_at is null
      and i.cancelled_at is null
    returning i.*
  )
  insert into public.audit_log (association_id, actor, entity, action, before)
  select
    target_association_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'invitation', 'invitation.cancelled',
    jsonb_build_object('email', c.email, 'role', 'association_admin')
  from cancelled c;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."remove_association_admin"(integer, uuid) FROM PUBLIC, "anon", "service_role";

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

REVOKE ALL ON FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid, integer) FROM PUBLIC, "anon", "authenticated";

ALTER TABLE "public"."invitation"
  ADD CONSTRAINT "invitation_association_id_fkey" FOREIGN KEY (association_id) REFERENCES public.association(id);

ALTER TABLE "public"."invitation"
  ADD CONSTRAINT "invitation_association_role_check" CHECK (((association_id IS NULL) OR (role IS NULL)));

ALTER TABLE "public"."invitation"
  ADD CONSTRAINT "invitation_to_one_check" CHECK ((num_nonnulls(organization_id, association_id) = 1));

CREATE UNIQUE INDEX invitation_open_association_idx ON public.invitation USING btree (association_id, email)
  WHERE ((accepted_at IS NULL) AND (cancelled_at IS NULL));

CREATE POLICY "Admins can read their associations' invitations" ON "public"."invitation"
  FOR SELECT
  TO "authenticated"
  USING ((private.can_manage_members(organization_id) OR private.is_association_admin(association_id)));

GRANT EXECUTE ON FUNCTION "public"."association_admins"(integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."association_admins"(integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."association_admins"(integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."remove_association_admin"(integer, uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."remove_association_admin"(integer, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."remove_association_admin"(integer, uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid, integer) TO "service_role";

REVOKE ALL ("association_id") ON TABLE "public"."invitation" FROM "authenticated";

GRANT SELECT ("association_id") ON TABLE "public"."invitation" TO "authenticated";
