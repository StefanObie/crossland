-- Gives every Association a Sport, and records who accepted responsibility for
-- its athletes' personal information (#94).

SET local check_function_bodies = off;

DROP FUNCTION "public"."create_association"(text);

CREATE TYPE "public"."sport" AS ENUM (
  'biathlon',
  'cross_country'
);

-- Written by hand: every Association so far is Biathlon. A new one has to
-- choose, so the default goes away again.
ALTER TABLE "public"."association"
  ADD COLUMN "sport" public.sport NOT NULL DEFAULT 'biathlon';

ALTER TABLE "public"."association"
  ALTER COLUMN "sport" DROP DEFAULT;

ALTER TABLE "public"."association"
  ADD COLUMN "responsibility_accepted_by" uuid;

ALTER TABLE "public"."association"
  ADD COLUMN "responsibility_accepted_at" timestamp WITH time zone;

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

  insert into public.association_member (association_id, user_id, is_admin)
  values (new_id, (select auth.uid()), true);

  return new_id;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."create_association"(text, public.sport, boolean) FROM PUBLIC, "anon", "service_role";

ALTER TABLE "public"."association"
  ADD CONSTRAINT "association_responsibility_check" CHECK (((responsibility_accepted_by IS NULL) = (responsibility_accepted_at IS NULL)));

GRANT EXECUTE ON FUNCTION "public"."create_association"(text, public.sport, boolean) TO "authenticated";
