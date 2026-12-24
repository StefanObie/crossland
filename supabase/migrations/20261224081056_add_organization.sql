-- Adds the Organization level between an Association and its Leagues (#63).

SET local check_function_bodies = off;

DROP FUNCTION "private"."default_results_slug"(integer, text);

DROP FUNCTION "public"."featured_league"();

CREATE TABLE "public"."organization" (
  "id"             integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  "association_id" integer NOT NULL,
  "name"           text    NOT NULL,
  CONSTRAINT "organization_association_id_name_key" UNIQUE (association_id, name),
  CONSTRAINT "organization_id_association_id_key" UNIQUE (id, association_id),
  CONSTRAINT "organization_name_check" CHECK ((name <> ''::text)),
  CONSTRAINT "organization_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."organization"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."organization" FROM "anon", "service_role";

ALTER TABLE "public"."league"
  ADD COLUMN "organization_id" integer NOT NULL DEFAULT 0;

REVOKE ALL ON SEQUENCE "public"."organization_id_seq" FROM "anon";

REVOKE ALL ON SEQUENCE "public"."organization_id_seq" FROM "authenticated";

REVOKE ALL ON SEQUENCE "public"."organization_id_seq" FROM "service_role";

CREATE OR REPLACE FUNCTION private.choose_league_organization()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
  organization_ids integer[];
begin
  if coalesce(new.organization_id, 0) = 0 then
    select array_agg(o.id) into organization_ids
    from public.organization o
    where o.association_id = new.association_id;
    if cardinality(organization_ids) > 1 then
      raise exception 'This association has more than one organization. Say which one hosts the league.'
        using errcode = '22023';
    end if;
    new.organization_id := coalesce(organization_ids[1], 0);
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.create_organization_for_association()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  insert into public.organization (association_id, name)
  values (new.id, new.name);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.default_results_slug (
  target_organization_id integer,
  league_name            text
)
  RETURNS text
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
declare
  base text;
  candidate text;
  n integer := 1;
begin
  select private.normalise_slug(o.name || ' ' || league_name) into base
  from public.organization o where o.id = target_organization_id;
  base := trim(both '-' from left(coalesce(base, ''), 80));
  if char_length(base) < 3 then
    base := 'league';
  end if;
  loop
    candidate := case when n = 1 then base else
      trim(both '-' from left(base, 80 - char_length('-' || n))) || '-' || n end;
    exit when not exists (select 1 from public.league l where l.results_slug = candidate);
    n := n + 1;
  end loop;
  return candidate;
end;
$function$;

CREATE OR REPLACE FUNCTION private.league_organization_is_fixed()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'A league''s organization cannot be changed';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.set_default_results_slug()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  if new.visibility = 'public' and new.results_slug is null then
    new.results_slug := private.default_results_slug(new.organization_id, new.name);
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.featured_league()
  RETURNS TABLE (
    name              text,
    organization_name text,
    league_date       date,
    results_slug      text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select l.name, o.name, l.league_date, l.results_slug
  from public.league l
  join public.organization o on o.id = l.organization_id
  where l.visibility = 'public'
    and l.league_date <= (now() at time zone 'Africa/Johannesburg')::date
  order by l.league_date desc, l.id desc
  limit 1;
$function$;

REVOKE ALL ON FUNCTION "public"."featured_league"() FROM PUBLIC, "service_role";

CREATE OR REPLACE FUNCTION public.league_results (
  slug text
)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select jsonb_build_object(
    'league_id', l.id,
    'name', l.name,
    'organization_name', o.name,
    'league_date', l.league_date,
    'season', l.season,
    'visibility', l.visibility,
    'pool_length_m', l.pool_length_m,
    'heats_total', (
      select count(distinct e.run_heat) from public.entry e where e.league_id = l.id
    ),
    'heats_closed', (
      select count(distinct r.run_heat) from public.league_race r
      where r.league_id = l.id and r.closed_at is not null
        and exists (
          select 1 from public.entry e
          where e.league_id = l.id and e.run_heat = r.run_heat
        )
    ),
    'athletes', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'full_name', t.full_name,
          'gender', t.gender,
          'age_category_code', t.age_category_code,
          'run_time', t.run_time,
          'swim_time', t.swim_time,
          'bonus_points', t.bonus_points
        )
        order by t.full_name, t.athlete_no
      )
      from private.published_times(l.id) t
      where t.run_time is not null or t.swim_time is not null
    ), '[]'::jsonb),
    'points_table', private.league_points_table(l.id)
  )
  from public.league l
  join public.organization o on o.id = l.organization_id
  where l.results_slug = slug and l.visibility <> 'private';
$function$;

-- Written by hand: every existing Association gets one Organization with its
-- name, and its Leagues move under that. Results slugs stay as they are.
INSERT INTO public.organization (association_id, name)
SELECT id, name FROM public.association ORDER BY id;

UPDATE public.league l
SET organization_id = o.id
FROM public.organization o
WHERE o.association_id = l.association_id;

ALTER TABLE "public"."organization"
  ADD CONSTRAINT "organization_association_id_fkey" FOREIGN KEY (association_id) REFERENCES public.association(id) ON DELETE CASCADE;

ALTER TABLE "public"."league"
  ADD CONSTRAINT "league_organization_fkey" FOREIGN KEY (organization_id, association_id) REFERENCES public.organization(id, association_id);

CREATE INDEX league_organization_idx ON public.league USING btree (organization_id);

CREATE TRIGGER association_create_organization
  AFTER INSERT ON public.association
  FOR EACH ROW
  EXECUTE FUNCTION private.create_organization_for_association();

CREATE TRIGGER league_choose_organization
  BEFORE INSERT ON public.league
  FOR EACH ROW
  EXECUTE FUNCTION private.choose_league_organization();

CREATE TRIGGER league_organization_is_fixed
  BEFORE UPDATE ON public.league
  FOR EACH ROW
  EXECUTE FUNCTION private.league_organization_is_fixed();

CREATE POLICY "Members can read their associations' organizations" ON "public"."organization"
  FOR SELECT
  TO "authenticated"
  USING (private.is_association_member(association_id));

GRANT EXECUTE ON FUNCTION "public"."featured_league"() TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."featured_league"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."featured_league"() TO "postgres";

REVOKE ALL ON TABLE "public"."organization" FROM "authenticated";

GRANT SELECT ON TABLE "public"."organization" TO "authenticated";
