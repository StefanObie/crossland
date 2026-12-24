-- Gives every Association, Organization and League an address name (#101).

SET local check_function_bodies = off;

ALTER TABLE "public"."association"
  ADD COLUMN "address_name" text NOT NULL DEFAULT ''::text;

ALTER TABLE "public"."league"
  ADD COLUMN "address_name" text NOT NULL DEFAULT ''::text;

ALTER TABLE "public"."organization"
  ADD COLUMN "address_name" text NOT NULL DEFAULT ''::text;

CREATE OR REPLACE FUNCTION private.free_address_name (
  name        text,
  fallback    text,
  taken       text[],
  league_date date   DEFAULT NULL::date
)
  RETURNS text
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
declare
  base text := coalesce(nullif(private.normalise_slug(name), ''), fallback);
  date_part text := coalesce('-' || to_char(league_date, 'YYYY-MM-DD'), '');
  ending text := date_part;
  candidate text;
  n integer := 1;
begin
  loop
    candidate := trim(both '-' from left(base, 80 - char_length(ending))) || ending;
    exit when candidate <> all (taken);
    n := n + 1;
    ending := date_part || '-' || n;
  end loop;
  return candidate;
end;
$function$;

CREATE OR REPLACE FUNCTION private.league_address_name_is_fixed()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  if new.address_name is distinct from old.address_name then
    raise exception 'A league''s address name cannot be changed';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.reserved_address_names()
  RETURNS text[]
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO ''
  AS $function$
  select array[
    'associations', 'auth', 'leagues', 'profile', 'results',
    'about', 'admin', 'api', 'athletes', 'contact', 'help', 'login', 'new',
    'org', 'privacy', 'register', 'settings', 'sign-in', 'sign-up', 'support',
    'terms'
  ];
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
      );
    when 'organization' then
      new.address_name := private.free_address_name(
        new.name, 'organization',
        array(
          select o.address_name from public.organization o
          where o.association_id = new.association_id
        )
      );
    when 'league' then
      new.address_name := private.free_address_name(
        new.name, 'league',
        array(
          select l.address_name from public.league l
          where l.organization_id = new.organization_id
        ),
        new.league_date
      );
  end case;
  return new;
end;
$function$;

-- Written by hand: every existing row gets the address name it would have got
-- when it was created, the oldest first.
DO $$
declare
  r record;
begin
  for r in select id, name from public.association order by id loop
    update public.association
    set address_name = private.free_address_name(
      r.name, 'association',
      private.reserved_address_names()
        || array(select a.address_name from public.association a)
    )
    where id = r.id;
  end loop;

  for r in select id, name, association_id from public.organization order by id loop
    update public.organization
    set address_name = private.free_address_name(
      r.name, 'organization',
      array(
        select o.address_name from public.organization o
        where o.association_id = r.association_id
      )
    )
    where id = r.id;
  end loop;

  for r in select id, name, league_date, organization_id from public.league order by id loop
    update public.league
    set address_name = private.free_address_name(
      r.name, 'league',
      array(
        select l.address_name from public.league l
        where l.organization_id = r.organization_id
      ),
      r.league_date
    )
    where id = r.id;
  end loop;
end;
$$;

ALTER TABLE "public"."association"
  ADD CONSTRAINT "association_address_name_format" CHECK (((address_name ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (char_length(address_name) <= 80)));

ALTER TABLE "public"."association"
  ADD CONSTRAINT "association_address_name_key" UNIQUE (address_name);

ALTER TABLE "public"."league"
  ADD CONSTRAINT "league_address_name_format" CHECK (((address_name ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (char_length(address_name) <= 80)));

ALTER TABLE "public"."league"
  ADD CONSTRAINT "league_address_name_key" UNIQUE (organization_id, address_name);

ALTER TABLE "public"."organization"
  ADD CONSTRAINT "organization_address_name_format" CHECK (((address_name ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (char_length(address_name) <= 80)));

ALTER TABLE "public"."organization"
  ADD CONSTRAINT "organization_address_name_key" UNIQUE (association_id, address_name);

CREATE TRIGGER association_set_address_name
  BEFORE INSERT ON public.association
  FOR EACH ROW
  EXECUTE FUNCTION private.set_address_name();

CREATE TRIGGER league_address_name_is_fixed
  BEFORE UPDATE ON public.league
  FOR EACH ROW
  EXECUTE FUNCTION private.league_address_name_is_fixed();

CREATE TRIGGER league_set_address_name
  BEFORE INSERT ON public.league
  FOR EACH ROW
  EXECUTE FUNCTION private.set_address_name();

CREATE TRIGGER organization_set_address_name
  BEFORE INSERT ON public.organization
  FOR EACH ROW
  EXECUTE FUNCTION private.set_address_name();
