SET local check_function_bodies = off;

DROP POLICY "Admins can delete athletes" ON "public"."athlete";

DROP POLICY "Admins can update athletes" ON "public"."athlete";

DROP POLICY "Admins can change their association's swim folder" ON "public"."swim_folder";

DROP POLICY "Admins can remove their association's swim folder" ON "public"."swim_folder";

DROP POLICY "Admins can set their association's swim folder" ON "public"."swim_folder";

CREATE TABLE "public"."association_admin" (
  "association_id" integer NOT NULL,
  "user_id"        uuid    NOT NULL,
  CONSTRAINT "association_admin_pkey" PRIMARY KEY (association_id, user_id)
);

ALTER TABLE "public"."association_admin"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."association_admin" FROM "anon", "service_role";

CREATE OR REPLACE FUNCTION private.is_association_admin (
  target_association_id integer
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (
    select 1 from public.association_admin a
    where a.association_id = target_association_id
      and a.user_id = (select auth.uid())
  );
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
  select private.is_association_admin(target_association_id)
    or exists (
      select 1
      from public.organization_member m
      join public.organization o on o.id = m.organization_id
      where o.association_id = target_association_id
        and m.user_id = (select auth.uid())
        and (m.is_admin or not as_admin)
    );
$function$;

CREATE OR REPLACE FUNCTION private.keep_last_association_admin()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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

  insert into public.association_admin (association_id, user_id)
  values (new_id, (select auth.uid()));

  insert into public.organization_member (organization_id, user_id, is_admin)
  select o.id, (select auth.uid()), true
  from public.organization o
  where o.association_id = new_id;

  return new_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_athlete_ages (
  target_association_id integer,
  year_taken            integer,
  ages                  jsonb
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  updated integer;
  submitted integer := jsonb_array_length(ages);
begin
  if not private.is_association_admin(target_association_id) then
    raise exception 'Only an Association Admin can upload ages'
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
$function$;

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
  if inviter_id is null or not (
    exists (
      select 1 from public.association_admin a
      where a.association_id = target_association_id and a.user_id = inviter_id
    )
    or exists (
      select 1
      from public.organization_member m
      join public.organization o on o.id = m.organization_id
      where o.association_id = target_association_id and m.user_id = inviter_id and m.is_admin
    )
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

ALTER TABLE "public"."association_admin"
  ADD CONSTRAINT "association_admin_association_id_fkey" FOREIGN KEY (association_id) REFERENCES public.association(id) ON DELETE CASCADE;

ALTER TABLE "public"."association_admin"
  ADD CONSTRAINT "association_admin_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX association_admin_user_idx ON public.association_admin USING btree (user_id);

CREATE TRIGGER association_admin_keep_last
  BEFORE DELETE OR UPDATE ON public.association_admin
  FOR EACH ROW
  EXECUTE FUNCTION private.keep_last_association_admin();

CREATE TRIGGER association_admin_refuse_truncate
  BEFORE TRUNCATE ON public.association_admin
  FOR EACH STATEMENT
  EXECUTE FUNCTION private.keep_last_association_admin();

CREATE POLICY "Members can read their associations' Association Admins" ON "public"."association_admin"
  FOR SELECT
  TO "authenticated"
  USING (private.is_association_member(association_id));

CREATE POLICY "Association Admins can delete athletes" ON "public"."athlete"
  FOR DELETE
  TO "authenticated"
  USING (private.is_association_admin(association_id));

CREATE POLICY "Association Admins can update athletes" ON "public"."athlete"
  FOR UPDATE
  TO "authenticated"
  USING (private.is_association_admin(association_id))
  WITH CHECK (private.is_association_admin(association_id));

CREATE POLICY "Association Admins can change their association's swim folder" ON "public"."swim_folder"
  FOR UPDATE
  TO "authenticated"
  USING (private.is_association_admin(association_id))
  WITH CHECK (private.is_association_admin(association_id));

CREATE POLICY "Association Admins can remove their association's swim folder" ON "public"."swim_folder"
  FOR DELETE
  TO "authenticated"
  USING (private.is_association_admin(association_id));

CREATE POLICY "Association Admins can set their association's swim folder" ON "public"."swim_folder"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (private.is_association_admin(association_id));

REVOKE ALL ON TABLE "public"."association_admin" FROM "authenticated";

GRANT SELECT ON TABLE "public"."association_admin" TO "authenticated";

-- Everyone who is an Admin now holds both Roles (#97), so nobody loses access:
-- their memberships keep is_admin, and each also becomes an Association Admin.
-- Written by hand, since the schema diff knows nothing about rows.
INSERT INTO "public"."association_admin" ("association_id", "user_id")
SELECT DISTINCT o.association_id, m.user_id
FROM "public"."organization_member" m
JOIN "public"."organization" o ON o.id = m.organization_id
WHERE m.is_admin;
