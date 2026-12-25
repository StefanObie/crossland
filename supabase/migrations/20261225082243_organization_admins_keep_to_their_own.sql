SET local check_function_bodies = off;

DROP POLICY "Admins can read their associations' audit log" ON "public"."audit_log";

DROP POLICY "Admins can read their associations' default teams" ON "public"."default_team_member";

DROP POLICY "Admins can read their associations' invitations" ON "public"."invitation";

DROP POLICY "Admins can create leagues" ON "public"."league";

DROP POLICY "Admins can delete leagues" ON "public"."league";

DROP POLICY "Admins can update leagues" ON "public"."league";

DROP POLICY "Team members can read their leagues" ON "public"."league";

DROP POLICY "Admins can add to league teams" ON "public"."league_team_member";

DROP POLICY "Admins can end league team entries" ON "public"."league_team_member";

DROP POLICY "Members can read their associations' memberships" ON "public"."organization_member";

CREATE OR REPLACE FUNCTION private.can_manage_members (
  target_organization_id integer
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select private.is_organization_member(target_organization_id, as_admin => true);
$function$;

CREATE OR REPLACE FUNCTION private.has_league_role (
  target_league_id integer,
  min_role         public.league_role DEFAULT NULL::public.league_role
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select private.is_league_admin(target_league_id)
    or exists (
      select 1 from public.league_team_member t
      where t.league_id = target_league_id
        and t.user_id = (select auth.uid())
        and t.ended_at is null
        and private.role_covers(t.role, min_role)
    );
$function$;

CREATE OR REPLACE FUNCTION private.is_league_admin (
  target_league_id integer
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (
    select 1 from public.league l
    where l.id = target_league_id
      and private.is_organization_member(l.organization_id, as_admin => true)
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_organization_member (
  target_organization_id integer,
  as_admin               boolean DEFAULT false
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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

CREATE POLICY "Admins can read their organizations' audit log" ON "public"."audit_log"
  FOR SELECT
  TO "authenticated"
  USING
    ((private.is_association_admin(association_id) OR private.is_organization_member(organization_id, as_admin => true) OR ((organization_id IS NULL) AND
    private.is_association_member(association_id, as_admin => true) AND
    ((entity <> ALL (ARRAY['member'::text, 'default_team'::text, 'invitation'::text])) OR (( SELECT count(*) AS count
   FROM public.organization o
  WHERE (o.association_id = audit_log.association_id)) = 1)))));

CREATE POLICY "Admins can read their organizations' default teams" ON "public"."default_team_member"
  FOR SELECT
  TO "authenticated"
  USING (private.can_manage_members(organization_id));

CREATE POLICY "Admins can read their organizations' invitations" ON "public"."invitation"
  FOR SELECT
  TO "authenticated"
  USING ((private.can_manage_members(organization_id) OR private.is_association_admin(association_id)));

CREATE POLICY "Admins can create leagues" ON "public"."league"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (private.is_organization_member(organization_id, as_admin => true));

CREATE POLICY "Admins can delete leagues" ON "public"."league"
  FOR DELETE
  TO "authenticated"
  USING (private.is_organization_member(organization_id, as_admin => true));

CREATE POLICY "Admins can update leagues" ON "public"."league"
  FOR UPDATE
  TO "authenticated"
  USING (private.is_organization_member(organization_id, as_admin => true))
  WITH CHECK (private.is_organization_member(organization_id, as_admin => true));

CREATE POLICY "Team members can read their leagues" ON "public"."league"
  FOR SELECT
  TO "authenticated"
  USING ((private.is_organization_member(organization_id, as_admin => true) OR private.has_league_role(id)));

CREATE POLICY "Admins can add to league teams" ON "public"."league_team_member"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (private.is_league_admin(league_id));

CREATE POLICY "Admins can end league team entries" ON "public"."league_team_member"
  FOR UPDATE
  TO "authenticated"
  USING (private.is_league_admin(league_id))
  WITH CHECK (private.is_league_admin(league_id));

CREATE POLICY "Members can read their organizations' memberships" ON "public"."organization_member"
  FOR SELECT
  TO "authenticated"
  USING ((organization_id IN ( SELECT o.id
   FROM public.organization o
  WHERE private.is_organization_member(o.id))));
