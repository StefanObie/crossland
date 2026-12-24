SET local check_function_bodies = off;

DROP POLICY "Timekeepers can fill in open heats, and Officials close and reo" ON "public"."league_race";

DROP POLICY "Timekeepers can reset open heats, and Officials any heat" ON "public"."league_race";

DROP POLICY "Timekeepers can start heats, and Officials close them" ON "public"."league_race";

CREATE OR REPLACE FUNCTION public.reopen_heat (
  target_league_id integer,
  target_run_heat  integer,
  reason           text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  actor text := coalesce((select auth.jwt() ->> 'email'), 'unknown');
  earlier_close record;
begin
  if not private.has_league_role(target_league_id, 'official') then
    raise exception 'Only an Official of the League can reopen a heat'
      using errcode = '42501';
  end if;
  -- \S matches anything but white space.
  if reason is null or reason !~ '\S' then
    raise exception 'Give a reason for reopening the heat'
      using errcode = '22023';
  end if;

  -- Locked, so two Officials reopening at once write one audit entry.
  select r.closed_at, r.closed_by into earlier_close
  from public.league_race r
  where r.league_id = target_league_id and r.run_heat = target_run_heat
    and r.closed_at is not null
  for update;
  if not found then
    return;
  end if;

  update public.league_race
  set closed_at = null, closed_by = null
  where league_id = target_league_id and run_heat = target_run_heat;

  insert into public.audit_log (league_id, actor, entity, action, before, after, reason)
  values (
    target_league_id, actor, 'league_race', 'reopen',
    jsonb_build_object('league_id', target_league_id, 'run_heat', target_run_heat,
      'closed_at', earlier_close.closed_at, 'closed_by', earlier_close.closed_by),
    jsonb_build_object('league_id', target_league_id, 'run_heat', target_run_heat,
      'closed_at', null, 'closed_by', null),
    reason
  );
end;
$function$;

REVOKE ALL ON FUNCTION "public"."reopen_heat"(integer, integer, text) FROM PUBLIC, "anon", "service_role";

CREATE POLICY "Timekeepers can fill in open heats" ON "public"."league_race"
  FOR UPDATE
  TO "authenticated"
  USING ((private.has_league_role(league_id, 'timekeeper'::public.league_role) AND (closed_at IS NULL)))
  WITH CHECK ((private.has_league_role(league_id, 'timekeeper'::public.league_role) AND (closed_at IS NULL)));

CREATE POLICY "Timekeepers can reset open heats" ON "public"."league_race"
  FOR DELETE
  TO "authenticated"
  USING ((private.has_league_role(league_id, 'timekeeper'::public.league_role) AND (closed_at IS NULL)));

CREATE POLICY "Timekeepers can start heats" ON "public"."league_race"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((private.has_league_role(league_id, 'timekeeper'::public.league_role) AND (closed_at IS NULL)));

GRANT EXECUTE ON FUNCTION "public"."reopen_heat"(integer, integer, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."reopen_heat"(integer, integer, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."reopen_heat"(integer, integer, text) TO "postgres";

REVOKE ALL ON TABLE "public"."league_race" FROM "authenticated";

REVOKE ALL ("device_id") ON TABLE "public"."league_race" FROM "authenticated";

GRANT INSERT ("device_id"), UPDATE ("device_id") ON TABLE "public"."league_race" TO "authenticated";

REVOKE ALL ("league_id") ON TABLE "public"."league_race" FROM "authenticated";

GRANT INSERT ("league_id"), UPDATE ("league_id") ON TABLE "public"."league_race" TO "authenticated";

REVOKE ALL ("run_heat") ON TABLE "public"."league_race" FROM "authenticated";

GRANT INSERT ("run_heat"), UPDATE ("run_heat") ON TABLE "public"."league_race" TO "authenticated";

REVOKE ALL ("started_at") ON TABLE "public"."league_race" FROM "authenticated";

GRANT INSERT ("started_at"), UPDATE ("started_at") ON TABLE "public"."league_race" TO "authenticated";

GRANT DELETE, SELECT ON TABLE "public"."league_race" TO "authenticated";
