SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.leagues_without_role (
  target_association_id integer
)
  RETURNS TABLE (
    name              text,
    league_date       date,
    organization_name text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select l.name, l.league_date, o.name
  from public.league l
  join public.organization o on o.id = l.organization_id
  where l.association_id = target_association_id
    and private.is_association_member(target_association_id)
    and not private.has_league_role(l.id)
  order by l.league_date, l.name, l.id;
$function$;

REVOKE ALL ON FUNCTION "public"."leagues_without_role"(integer) FROM PUBLIC, "anon", "service_role";

GRANT EXECUTE ON FUNCTION "public"."leagues_without_role"(integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."leagues_without_role"(integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."leagues_without_role"(integer) TO "postgres";
