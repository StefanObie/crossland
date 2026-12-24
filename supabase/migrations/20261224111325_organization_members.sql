-- Moves Members and the Admin flag from the Association to its Organization (#95).

SET local check_function_bodies = off;

ALTER TABLE "public"."association_member"
  DROP CONSTRAINT "association_member_association_id_fkey";

ALTER TABLE "public"."association_member"
  DROP CONSTRAINT "association_member_user_id_fkey";

ALTER TABLE "public"."default_team_member"
  DROP CONSTRAINT "default_team_member_association_id_user_id_fkey";

DROP FUNCTION "public"."association_members"(integer);

DROP FUNCTION "public"."remove_member"(integer, uuid);

DROP FUNCTION "public"."set_member_admin"(integer, uuid, boolean);

CREATE TABLE "public"."organization_member" (
  "organization_id" integer NOT NULL,
  "user_id"         uuid    NOT NULL,
  "is_admin"        boolean NOT NULL DEFAULT false,
  CONSTRAINT "organization_member_pkey" PRIMARY KEY (organization_id, user_id)
);

ALTER TABLE "public"."organization_member"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."organization_member" FROM "anon", "service_role";

ALTER TABLE "public"."audit_log"
  ADD COLUMN "organization_id" integer;

CREATE OR REPLACE FUNCTION private.can_manage_members (
  target_organization_id integer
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
      and private.is_association_member(o.association_id, as_admin => true)
  );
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
  join public.organization_member m
    on m.organization_id = new.organization_id and m.user_id = d.user_id
  where d.association_id = new.association_id;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.default_team_member_requires_member()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.is_association_member (
  target_association_id integer,
  as_admin              boolean DEFAULT false
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (
    select 1
    from public.organization_member m
    join public.organization o on o.id = m.organization_id
    where o.association_id = target_association_id
      and m.user_id = (select auth.uid())
      and (m.is_admin or not as_admin)
  );
$function$;

CREATE OR REPLACE FUNCTION private.keep_last_admin()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.league_team_member_requires_member()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.leave_default_team()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.create_association (
  association_name        text,
  association_sport       public.sport,
  responsibility_accepted boolean
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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

  insert into public.organization_member (organization_id, user_id, is_admin)
  select o.id, (select auth.uid()), true
  from public.organization o
  where o.association_id = new_id;

  return new_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.organization_members (
  target_organization_id integer
)
  RETURNS TABLE (
    user_id  uuid,
    email    text,
    is_admin boolean
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select m.user_id, u.email::text, m.is_admin
  from public.organization_member m
  join auth.users u on u.id = m.user_id
  where m.organization_id = target_organization_id
    and private.can_manage_members(target_organization_id)
  order by u.email;
$function$;

REVOKE ALL ON FUNCTION "public"."organization_members"(integer) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.remove_member (
  target_organization_id integer,
  member_user_id         uuid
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
$function$;

REVOKE ALL ON FUNCTION "public"."remove_member"(integer, uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.send_invitation (
  target_association_id integer,
  invitee_email         text,
  invitee_role          public.league_role,
  invitee_league_id     integer,
  new_secret_hash       text,
  inviter_id            uuid
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

REVOKE ALL ON FUNCTION "public"."set_member_admin"(integer, uuid, boolean) FROM PUBLIC, "anon", "service_role";

ALTER TABLE "public"."audit_log"
  ADD CONSTRAINT "audit_log_organization_check" CHECK (((organization_id IS NULL) OR (association_id IS NOT NULL)));

ALTER TABLE "public"."audit_log"
  ADD CONSTRAINT "audit_log_organization_fkey" FOREIGN KEY (organization_id, association_id) REFERENCES public.organization(id, association_id);

ALTER TABLE "public"."default_team_member"
  ADD CONSTRAINT "default_team_member_association_id_fkey" FOREIGN KEY (association_id) REFERENCES public.association(id) ON DELETE CASCADE;

-- Written by hand: every Member moves to their Association's only Organization,
-- with their Admin flag, before the old table goes.
INSERT INTO public.organization_member (organization_id, user_id, is_admin)
SELECT o.id, m.user_id, m.is_admin
FROM public.association_member m
JOIN public.organization o ON o.association_id = m.association_id;

DROP TABLE "public"."association_member";

ALTER TABLE "public"."organization_member"
  ADD CONSTRAINT "organization_member_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES public.organization(id) ON DELETE CASCADE;

ALTER TABLE "public"."organization_member"
  ADD CONSTRAINT "organization_member_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX audit_log_organization_idx ON public.audit_log USING btree (organization_id);

CREATE INDEX organization_member_user_idx ON public.organization_member USING btree (user_id);

CREATE TRIGGER default_team_member_validate_member
  AFTER INSERT ON public.default_team_member
  FOR EACH ROW
  EXECUTE FUNCTION private.default_team_member_requires_member();

CREATE OR REPLACE TRIGGER league_team_member_validate_member
  AFTER INSERT ON public.league_team_member
  FOR EACH ROW
  EXECUTE FUNCTION private.league_team_member_requires_member();

CREATE TRIGGER organization_member_keep_last_admin
  BEFORE DELETE OR UPDATE ON public.organization_member
  FOR EACH ROW
  EXECUTE FUNCTION private.keep_last_admin();

CREATE TRIGGER organization_member_leave_default_team
  AFTER DELETE ON public.organization_member
  FOR EACH ROW
  EXECUTE FUNCTION private.leave_default_team();

CREATE POLICY "Members can read their associations' memberships" ON "public"."organization_member"
  FOR SELECT
  TO "authenticated"
  USING ((organization_id IN ( SELECT o.id
   FROM public.organization o
  WHERE private.is_association_member(o.association_id))));

GRANT EXECUTE ON FUNCTION "public"."organization_members"(integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."organization_members"(integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."organization_members"(integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."remove_member"(integer, uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."remove_member"(integer, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."remove_member"(integer, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_member_admin"(integer, uuid, boolean) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."set_member_admin"(integer, uuid, boolean) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_member_admin"(integer, uuid, boolean) TO "postgres";

REVOKE ALL ON TABLE "public"."organization_member" FROM "authenticated";

GRANT SELECT ON TABLE "public"."organization_member" TO "authenticated";
