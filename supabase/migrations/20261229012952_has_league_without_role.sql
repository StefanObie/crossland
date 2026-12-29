SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.has_league_without_role (
  target_organization_id integer,
  target_address_name    text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (
    select 1 from public.league l
    where l.organization_id = target_organization_id
      and l.address_name = target_address_name
      and private.is_association_member(l.association_id)
      and not private.has_league_role(l.id)
  );
$function$;

REVOKE ALL ON FUNCTION "public"."has_league_without_role"(integer, text) FROM PUBLIC, "anon", "service_role";

GRANT EXECUTE ON FUNCTION "public"."has_league_without_role"(integer, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."has_league_without_role"(integer, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."has_league_without_role"(integer, text) TO "postgres";
