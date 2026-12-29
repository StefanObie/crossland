-- Lets an Admin change an address name, and keeps the old ones (#103).

SET local check_function_bodies = off;

CREATE TABLE "public"."old_address" (
  "id"              integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  "association_id"  integer NOT NULL,
  "organization_id" integer,
  "league_id"       integer,
  "address_name"    text    NOT NULL,
  CONSTRAINT "old_address_league_check" CHECK (((league_id IS NULL) OR (organization_id IS NOT NULL))),
  CONSTRAINT "old_address_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."old_address"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."old_address" FROM "anon", "service_role";

REVOKE ALL ON SEQUENCE "public"."old_address_id_seq" FROM "anon";

REVOKE ALL ON SEQUENCE "public"."old_address_id_seq" FROM "authenticated";

REVOKE ALL ON SEQUENCE "public"."old_address_id_seq" FROM "service_role";

CREATE OR REPLACE FUNCTION private.league_address_name_is_fixed()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  if new.address_name is distinct from old.address_name
    and current_user <> 'postgres'
  then
    raise exception 'A league''s address name can only be changed by change_address';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.set_address_name()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.change_address (
  level            text,
  target_id        integer,
  new_address_name text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  tidied text := private.normalise_slug(new_address_name);
  target_association_id integer;
  target_organization_id integer;
  target_league_id integer;
  target_date date;
  old_name text;
  had_before boolean;
  taken boolean;
begin
  -- The lock set_address_name takes, so nothing new gets this name meanwhile.
  perform pg_advisory_xact_lock(hashtext('address_name'));

  case level
    when 'association' then
      select a.id, a.address_name into target_association_id, old_name
      from public.association a
      where a.id = target_id and private.is_association_admin(a.id);
    when 'organization' then
      select o.association_id, o.id, o.address_name
      into target_association_id, target_organization_id, old_name
      from public.organization o
      where o.id = target_id and private.is_organization_member(o.id, as_admin => true);
    when 'league' then
      select l.association_id, l.organization_id, l.id, l.league_date, l.address_name
      into target_association_id, target_organization_id, target_league_id, target_date, old_name
      from public.league l
      where l.id = target_id and private.is_league_admin(l.id);
    else
      raise exception 'Only an association, organization or league has an address'
        using errcode = '22023';
  end case;
  if target_association_id is null then
    raise exception 'Only an Admin can change this address.' using errcode = '42501';
  end if;

  if tidied = old_name then
    return old_name;
  end if;
  if coalesce(tidied, '') = '' or char_length(tidied) > 80 then
    raise exception 'Use 1 to 80 letters, digits and hyphens.' using errcode = '22023';
  end if;

  select exists (
    select 1 from public.old_address past
    where past.association_id = target_association_id
      and past.organization_id is not distinct from target_organization_id
      and past.league_id is not distinct from target_league_id
      and past.address_name = tidied
  ) into had_before;

  -- One the League had before may have a counter after the date.
  if target_league_id is not null and not had_before
    and right(tidied, 11) <> '-' || to_char(target_date, 'YYYY-MM-DD')
  then
    raise exception 'A league''s address has to end in its date, %.',
      to_char(target_date, 'YYYY-MM-DD')
      using errcode = '22023';
  end if;

  if level = 'association' and tidied = any (private.reserved_address_names()) then
    raise exception 'The app keeps that address for its own pages. Choose another one.'
      using errcode = '23505';
  end if;

  -- Nothing else can have one that this had before.
  taken := not had_before and case level
    when 'association' then
      exists (select 1 from public.association a where a.address_name = tidied)
      or exists (
        select 1 from public.old_address past
        where past.organization_id is null and past.address_name = tidied
      )
    when 'organization' then
      exists (
        select 1 from public.organization o
        where o.association_id = target_association_id and o.address_name = tidied
      )
      or exists (
        select 1 from public.old_address past
        where past.association_id = target_association_id
          and past.organization_id is not null and past.league_id is null
          and past.address_name = tidied
      )
    else
      exists (
        select 1 from public.league l
        where l.organization_id = target_organization_id and l.address_name = tidied
      )
      or exists (
        select 1 from public.old_address past
        where past.organization_id = target_organization_id
          and past.league_id is not null and past.address_name = tidied
      )
  end;
  if taken then
    raise exception 'That address is already taken. Choose another one.' using errcode = '23505';
  end if;

  case level
    when 'association' then
      update public.association set address_name = tidied where id = target_id;
    when 'organization' then
      update public.organization set address_name = tidied where id = target_id;
    else
      update public.league set address_name = tidied where id = target_id;
  end case;

  delete from public.old_address past
  where past.association_id = target_association_id
    and past.organization_id is not distinct from target_organization_id
    and past.league_id is not distinct from target_league_id
    and past.address_name = tidied;
  insert into public.old_address (association_id, organization_id, league_id, address_name)
  values (target_association_id, target_organization_id, target_league_id, old_name);

  -- A League's entry names only the League (see audit_log).
  insert into public.audit_log
    (league_id, association_id, organization_id, actor, entity, action, before, after)
  values (
    target_league_id,
    case when target_league_id is null then target_association_id end,
    case when target_league_id is null then target_organization_id end,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'address_name',
    'change',
    jsonb_build_object('address_name', old_name),
    jsonb_build_object('address_name', tidied)
  );

  return tidied;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."change_address"(text, integer, text) FROM PUBLIC, "anon", "service_role";

ALTER TABLE "public"."old_address"
  ADD CONSTRAINT "old_address_association_id_fkey" FOREIGN KEY (association_id) REFERENCES public.association(id) ON DELETE CASCADE;

ALTER TABLE "public"."old_address"
  ADD CONSTRAINT "old_address_league_id_fkey" FOREIGN KEY (league_id) REFERENCES public.league(id) ON DELETE CASCADE;

ALTER TABLE "public"."old_address"
  ADD CONSTRAINT "old_address_organization_fkey" FOREIGN KEY (organization_id, association_id) REFERENCES public.organization(id, association_id) ON DELETE CASCADE;

CREATE UNIQUE INDEX old_address_association_key ON public.old_address USING btree (address_name)
  WHERE (organization_id IS NULL);

CREATE UNIQUE INDEX old_address_league_key ON public.old_address USING btree (organization_id, address_name)
  WHERE (league_id IS NOT NULL);

CREATE UNIQUE INDEX old_address_organization_key ON public.old_address USING btree (association_id, address_name)
  WHERE ((organization_id IS NOT NULL) AND (league_id IS NULL));

CREATE POLICY "Members can read old addresses of what they can read" ON "public"."old_address"
  FOR SELECT
  TO "authenticated"
  USING (
CASE
    WHEN (league_id IS NULL) THEN private.is_association_member(association_id)
    ELSE private.has_league_role(league_id)
END);

GRANT EXECUTE ON FUNCTION "public"."change_address"(text, integer, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."change_address"(text, integer, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."change_address"(text, integer, text) TO "postgres";

REVOKE ALL ON TABLE "public"."old_address" FROM "authenticated";

GRANT SELECT ON TABLE "public"."old_address" TO "authenticated";
