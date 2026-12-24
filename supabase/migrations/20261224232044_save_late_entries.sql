SET local check_function_bodies = off;

DROP FUNCTION "public"."save_reconciliation"(integer, integer, jsonb);

CREATE OR REPLACE FUNCTION public.save_reconciliation (
  target_league_id integer,
  target_run_heat  integer,
  reconciliation   jsonb,
  late_entries     jsonb   DEFAULT '[]'::jsonb
)
  RETURNS timestamp WITH time zone
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  actor text := coalesce((select auth.jwt() ->> 'email'), 'unknown');
  closed timestamptz := now();
  before_state jsonb;
  duplicate integer;
  target_association_id integer;
  late record;
  stored record;
  entered_heat integer;
begin
  if not private.has_league_role(target_league_id, 'official') then
    raise exception 'Only an Official of the League can save a Reconciliation'
      using errcode = '42501';
  end if;
  -- A Closed heat's results are published: changing them means reopening
  -- the heat with a reason first.
  if private.heat_is_closed(target_league_id, target_run_heat) then
    raise exception 'Heat % is closed. Reopen it to change its Reconciliation.', target_run_heat
      using errcode = '42501';
  end if;
  if jsonb_array_length(reconciliation) = 0 then
    raise exception 'A Reconciliation needs at least one row'
      using errcode = '22023';
  end if;
  select (r ->> 'athlete_no')::integer into duplicate
  from jsonb_array_elements(reconciliation) r
  where r ->> 'athlete_no' is not null
  group by 1
  having count(*) > 1
  limit 1;
  if duplicate is not null then
    raise exception '#% is on more than one row', duplicate
      using errcode = '23505';
  end if;

  -- The Late entry rules (GLOSSARY.md): an athlete of the Association, with an
  -- Age category for their stored gender, in this heat and with no swim slot.
  -- One already entered in this heat is left as they are, and one entered in
  -- another heat is refused rather than moved, in the words of
  -- alreadyOnStartListMessage (lib/leagues/late-entry.ts). In Athlete number
  -- order, so two saves that share athletes can't deadlock.
  select l.association_id into target_association_id
  from public.league l where l.id = target_league_id;
  for late in
    select (e ->> 'athlete_no')::integer as athlete_no,
      e ->> 'age_category_code' as age_category_code,
      e ->> 'gender' as gender
    from jsonb_array_elements(late_entries) e
    order by 1
  loop
    select e.run_heat into entered_heat from public.entry e
    where e.league_id = target_league_id and e.athlete_no = late.athlete_no;
    if not found then
      select a.full_name, a.gender::text as gender into stored
      from public.athlete a
      where a.association_id = target_association_id
        and a.athlete_no = late.athlete_no;
      if not found then
        raise exception '#% is not an athlete of the Association.', late.athlete_no
          using errcode = '22023';
      end if;
      if late.age_category_code is null or late.gender is null then
        raise exception 'Choose an age category for #%.', late.athlete_no
          using errcode = '22023';
      end if;
      if late.gender <> stored.gender then
        raise exception '% is stored as %. Choose a matching age category.',
          stored.full_name,
          case stored.gender when 'F' then 'female' else 'male' end
          using errcode = '22023';
      end if;

      -- Someone else may be adding them at this moment: this waits for them,
      -- and the heat they got is read back below.
      insert into public.entry (league_id, athlete_no, run_heat, age_category_code)
      values (target_league_id, late.athlete_no, target_run_heat, late.age_category_code)
      on conflict (league_id, athlete_no) do nothing;
      select e.run_heat into entered_heat from public.entry e
      where e.league_id = target_league_id and e.athlete_no = late.athlete_no;
    end if;
    if entered_heat <> target_run_heat then
      raise exception '#% is already on the Start list in heat %', late.athlete_no, entered_heat
        using errcode = '23505';
    end if;
  end loop;

  before_state := private.reconciliation_state(target_league_id, target_run_heat);

  delete from public.reconciliation_row
  where league_id = target_league_id and run_heat = target_run_heat;
  insert into public.reconciliation_row (
    league_id, run_heat, row_no, athlete_no, run_time, status,
    position_capture_id, time_capture_id
  )
  select target_league_id, target_run_heat, r.row_no::integer,
    (r.value ->> 'athlete_no')::integer, r.value ->> 'run_time',
    coalesce(r.value ->> 'status', 'ok'),
    r.value ->> 'position_capture_id', r.value ->> 'time_capture_id'
  from jsonb_array_elements(reconciliation) with ordinality as r (value, row_no);

  -- A heat's Run results are exactly the athletes on its Reconciliation:
  -- an athlete changed or removed from a row loses their result.
  delete from public.run_result rr
  where rr.league_id = target_league_id and rr.run_heat = target_run_heat
    and not exists (
      select 1 from public.reconciliation_row r
      where r.league_id = target_league_id and r.run_heat = target_run_heat
        and r.athlete_no = rr.athlete_no
    );
  insert into public.run_result (
    league_id, athlete_no, run_heat, run_time, status, source,
    overridden_by, override_reason
  )
  select league_id, athlete_no, run_heat,
    case when status = 'ok' then run_time end, status, 'manual',
    actor, 'reconciliation save'
  from public.reconciliation_row
  where league_id = target_league_id and run_heat = target_run_heat
    and athlete_no is not null
  on conflict (league_id, athlete_no, run_heat) do update set
    run_time = excluded.run_time,
    status = excluded.status,
    source = excluded.source,
    overridden_by = excluded.overridden_by,
    override_reason = excluded.override_reason;

  insert into public.league_race (league_id, run_heat, closed_at, closed_by)
  values (target_league_id, target_run_heat, closed, actor)
  on conflict (league_id, run_heat) do update set
    closed_at = excluded.closed_at,
    closed_by = excluded.closed_by;

  insert into public.audit_log (league_id, actor, entity, action, before, after, reason)
  values (
    target_league_id, actor, 'reconciliation', 'reconcile-save',
    before_state,
    private.reconciliation_state(target_league_id, target_run_heat),
    format('Reconciled run heat %s', target_run_heat)
  ), (
    target_league_id, actor, 'league_race', 'close',
    null,
    jsonb_build_object('league_id', target_league_id, 'run_heat', target_run_heat,
      'closed_at', closed, 'closed_by', actor),
    format('Closed run heat %s', target_run_heat)
  );

  return closed;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."save_reconciliation"(integer, integer, jsonb, jsonb) FROM PUBLIC, "anon", "service_role";

GRANT EXECUTE ON FUNCTION "public"."save_reconciliation"(integer, integer, jsonb, jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."save_reconciliation"(integer, integer, jsonb, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_reconciliation"(integer, integer, jsonb, jsonb) TO "postgres";
