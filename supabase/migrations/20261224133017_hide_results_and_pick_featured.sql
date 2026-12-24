-- The maintainer's two switches on an Association: hide its results, and let
-- the home page feature it (#93).

SET local check_function_bodies = off;

ALTER TABLE "public"."association"
  ADD COLUMN "results_hidden" boolean NOT NULL DEFAULT false;

-- Written by hand: every Association so far may be featured. A new one may not
-- until the maintainer says so, so the default changes straight away.
ALTER TABLE "public"."association"
  ADD COLUMN "may_be_featured" boolean NOT NULL DEFAULT true;

ALTER TABLE "public"."association"
  ALTER COLUMN "may_be_featured" SET DEFAULT false;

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
  join public.association a on a.id = l.association_id
  where l.visibility = 'public'
    and a.may_be_featured
    and not a.results_hidden
    and l.league_date <= (now() at time zone 'Africa/Johannesburg')::date
  order by l.league_date desc, l.id desc
  limit 1;
$function$;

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
  join public.association a on a.id = l.association_id
  where l.results_slug = slug
    and l.visibility <> 'private'
    and not a.results_hidden;
$function$;
