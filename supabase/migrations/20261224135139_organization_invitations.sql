-- Moves Invitations and Default teams from the Association to its Organization (#96).

SET local check_function_bodies = off;

DROP POLICY "Admins can add to default teams" ON "public"."default_team_member";

DROP POLICY "Admins can read their associations' default teams" ON "public"."default_team_member";

DROP POLICY "Admins can remove from default teams" ON "public"."default_team_member";

DROP POLICY "Admins can read their associations' invitations" ON "public"."invitation";

DROP TRIGGER "default_team_member_validate_member" ON "public"."default_team_member";

DROP TRIGGER "organization_member_leave_default_team" ON "public"."organization_member";

DROP INDEX "public"."invitation_open_idx";

ALTER TABLE "public"."default_team_member"
  DROP CONSTRAINT "default_team_member_association_id_fkey";

ALTER TABLE "public"."default_team_member"
  DROP CONSTRAINT "default_team_member_pkey";

ALTER TABLE "public"."invitation"
  DROP CONSTRAINT "invitation_association_id_fkey";

DROP FUNCTION "private"."default_team_member_requires_member"();

DROP FUNCTION "private"."leave_default_team"();

DROP FUNCTION "public"."my_pending_invitations"();

DROP FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid);

-- Written by hand: every Default team entry and Invitation, open or not, moves
-- to its Association's only Organization before the old column goes. An
-- Invitation keeps its secret and expiry, so links already sent still work. The
-- subqueries fail if an Association somehow has two Organizations, rather than
-- choosing one.
ALTER TABLE "public"."default_team_member"
  ADD COLUMN "organization_id" integer;

UPDATE public.default_team_member d
SET organization_id = (SELECT o.id FROM public.organization o WHERE o.association_id = d.association_id);

ALTER TABLE "public"."default_team_member"
  ALTER COLUMN "organization_id" SET NOT NULL;

ALTER TABLE "public"."default_team_member"
  DROP COLUMN "association_id";

ALTER TABLE "public"."invitation"
  ADD COLUMN "organization_id" integer;

UPDATE public.invitation i
SET organization_id = (SELECT o.id FROM public.organization o WHERE o.association_id = i.association_id);

ALTER TABLE "public"."invitation"
  ALTER COLUMN "organization_id" SET NOT NULL;

ALTER TABLE "public"."invitation"
  DROP COLUMN "association_id";

CREATE OR REPLACE FUNCTION private.audit_default_team_change()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.copy_default_team()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  insert into public.league_team_member (league_id, user_id, role)
  select new.id, d.user_id, d.role
  from public.default_team_member d
  where d.organization_id = new.organization_id;
  return null;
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
    jsonb_build_object(
      'email', target.email, 'role', target.role, 'league_id', target.league_id,
      'league_team_entry_added', applied_league_id is not null
    )
  );

  return query select
    target_association_id,
    target.role,
    applied_league_id;
end;
$function$;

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
    and private.can_manage_members(i.organization_id)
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
    (select o.association_id from public.organization o where o.id = target.organization_id),
    target.organization_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'invitation', 'invitation.cancelled',
    jsonb_build_object('email', target.email, 'role', target.role, 'league_id', target.league_id)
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
  select o.name, i.expires_at
  from public.invitation i
  join public.organization o on o.id = i.organization_id
  where i.email = lower((select auth.jwt() ->> 'email'))
    and i.accepted_at is null
    and i.cancelled_at is null
    and i.expires_at > now()
  order by i.expires_at;
$function$;

REVOKE ALL ON FUNCTION "public"."my_pending_invitations"() FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.send_invitation (
  target_organization_id integer,
  invitee_email          text,
  invitee_role           public.league_role,
  invitee_league_id      integer,
  new_secret_hash        text,
  inviter_id             uuid
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  normalized text := lower(trim(coalesce(invitee_email, '')));
  sender_email text := coalesce((select u.email from auth.users u where u.id = inviter_id), 'unknown');
  target_association_id integer := (
    select o.association_id from public.organization o where o.id = target_organization_id
  );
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

  select * into existing
  from public.invitation i
  where i.organization_id = target_organization_id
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

    insert into public.audit_log (association_id, organization_id, actor, entity, action, before, after)
    values (
      target_association_id, target_organization_id, sender_email, 'invitation', 'invitation.replaced',
      jsonb_build_object('email', normalized, 'role', existing.role, 'league_id', existing.league_id),
      jsonb_build_object('email', normalized, 'role', invitee_role, 'league_id', invitee_league_id)
    );
  else
    insert into public.invitation (
      organization_id, email, role, league_id, secret_hash, invited_by, invited_by_email
    )
    values (
      target_organization_id, normalized, invitee_role, invitee_league_id, new_secret_hash,
      inviter_id, sender_email
    )
    returning id into invitation_id;

    insert into public.audit_log (association_id, organization_id, actor, entity, action, after)
    values (
      target_association_id, target_organization_id, sender_email, 'invitation', 'invitation.sent',
      jsonb_build_object('email', normalized, 'role', invitee_role, 'league_id', invitee_league_id)
    );
  end if;

  return invitation_id;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid) FROM PUBLIC, "anon", "authenticated";

ALTER TABLE "public"."default_team_member"
  ADD CONSTRAINT "default_team_member_organization_id_user_id_fkey" FOREIGN KEY (organization_id, user_id) REFERENCES public.organization_member(organization_id, user_id)
    ON DELETE CASCADE;

ALTER TABLE "public"."default_team_member"
  ADD CONSTRAINT "default_team_member_pkey" PRIMARY KEY (organization_id, user_id, ROLE);

ALTER TABLE "public"."invitation"
  ADD CONSTRAINT "invitation_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES public.organization(id);

CREATE UNIQUE INDEX invitation_open_idx ON public.invitation USING btree (organization_id, email)
  WHERE ((accepted_at IS NULL) AND (cancelled_at IS NULL));

CREATE POLICY "Admins can add to default teams" ON "public"."default_team_member"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (private.can_manage_members(organization_id));

CREATE POLICY "Admins can read their associations' default teams" ON "public"."default_team_member"
  FOR SELECT
  TO "authenticated"
  USING (private.can_manage_members(organization_id));

CREATE POLICY "Admins can remove from default teams" ON "public"."default_team_member"
  FOR DELETE
  TO "authenticated"
  USING (private.can_manage_members(organization_id));

CREATE POLICY "Admins can read their associations' invitations" ON "public"."invitation"
  FOR SELECT
  TO "authenticated"
  USING (private.can_manage_members(organization_id));

GRANT EXECUTE ON FUNCTION "public"."my_pending_invitations"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."my_pending_invitations"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_pending_invitations"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."send_invitation"(integer, text, public.league_role, integer, text, uuid) TO "service_role";

REVOKE ALL ("organization_id") ON TABLE "public"."invitation" FROM "authenticated";

GRANT SELECT ("organization_id") ON TABLE "public"."invitation" TO "authenticated";
