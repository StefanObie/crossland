-- Give every athlete a permanent internal number and point entries, position
-- scans, Run results and swim results at it (#62). Generated, except for the
-- updates that fill it in on the rows already stored.

SET local check_function_bodies = off;

ALTER TABLE "public"."entry"
  DROP CONSTRAINT "entry_association_id_athlete_no_fkey";

ALTER TABLE "public"."position_capture"
  DROP CONSTRAINT "position_capture_association_id_athlete_no_fkey";

ALTER TABLE "public"."run_result"
  DROP CONSTRAINT "run_result_association_id_athlete_no_fkey";

ALTER TABLE "public"."swim_result"
  DROP CONSTRAINT "swim_result_association_id_athlete_no_fkey";

DROP FUNCTION "private"."published_times"(integer);

ALTER TABLE "public"."athlete"
  ADD COLUMN "id" integer GENERATED ALWAYS AS IDENTITY NOT NULL;

REVOKE ALL ON SEQUENCE "public"."athlete_id_seq" FROM "anon";

REVOKE ALL ON SEQUENCE "public"."athlete_id_seq" FROM "authenticated";

REVOKE ALL ON SEQUENCE "public"."athlete_id_seq" FROM "service_role";

ALTER TABLE "public"."entry"
  ADD COLUMN "athlete_id" integer NOT NULL DEFAULT 0;

ALTER TABLE "public"."position_capture"
  ADD COLUMN "athlete_id" integer;

ALTER TABLE "public"."run_result"
  ADD COLUMN "athlete_id" integer NOT NULL DEFAULT 0;

ALTER TABLE "public"."swim_result"
  ADD COLUMN "athlete_id" integer NOT NULL DEFAULT 0;

-- Written by hand: adding athlete.id numbered the stored athletes. Each stored
-- row gets the number of the athlete its Association and Athlete number point
-- at. The old foreign keys made sure there is one. Skips match none and stay
-- empty.
UPDATE public.entry r
SET athlete_id = a.id
FROM public.athlete a
WHERE a.association_id = r.association_id AND a.athlete_no = r.athlete_no;

UPDATE public.position_capture r
SET athlete_id = a.id
FROM public.athlete a
WHERE a.association_id = r.association_id AND a.athlete_no = r.athlete_no;

UPDATE public.run_result r
SET athlete_id = a.id
FROM public.athlete a
WHERE a.association_id = r.association_id AND a.athlete_no = r.athlete_no;

UPDATE public.swim_result r
SET athlete_id = a.id
FROM public.athlete a
WHERE a.association_id = r.association_id AND a.athlete_no = r.athlete_no;

CREATE OR REPLACE FUNCTION private.published_times (
  target_league_id integer
)
  RETURNS TABLE (
    athlete_id        integer,
    athlete_no        integer,
    full_name         text,
    gender            public.gender,
    age_category_code text,
    run_time          text,
    swim_time         text,
    bonus_points      numeric,
    missing_age       boolean
  )
  LANGUAGE sql
  STABLE
  SET search_path TO ''
  AS $function$
  select e.athlete_id, e.athlete_no, a.full_name, a.gender, e.age_category_code,
    run.run_time, swim.swim_time, bonus.bonus_points,
    coalesce(bonus.missing_age, false)
  from public.entry e
  join public.athlete a on a.id = e.athlete_id
  left join lateral (
    select rr.run_time
    from public.run_result rr
    join public.league_race r
      on r.league_id = rr.league_id and r.run_heat = rr.run_heat
    where rr.league_id = e.league_id
      and rr.athlete_id = e.athlete_id
      and rr.status = 'ok'
      and rr.run_time is not null
      and r.closed_at is not null
    order by rr.run_heat = e.run_heat desc, rr.run_heat
    limit 1
  ) run on true
  left join lateral (
    select sr.swim_time
    from public.swim_result sr
    where sr.league_id = e.league_id
      and sr.athlete_id = e.athlete_id
      and sr.status = 'ok'
      and sr.swim_time is not null
  ) swim on true
  left join lateral (
    select private.age_bonus_points(
      p.season_year, a.birth_year, p.age_from, p.bonus_points_per_year
    ) as bonus_points,
    a.birth_year is null and p.bonus_points_per_year > 0 as missing_age
    from public.points_table p
    join public.league l on l.id = e.league_id
    where p.gender = a.gender
      and p.age_category_code = e.age_category_code
      and p.effective_from = (
        select max(p2.effective_from) from public.points_table p2
        where p2.effective_from <= l.league_date
      )
  ) bonus on true
  where e.league_id = target_league_id;
$function$;

CREATE OR REPLACE FUNCTION private.set_athlete_id()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  new.athlete_id := case when new.athlete_no is not null then coalesce(
    (
      select a.id from public.athlete a
      where a.association_id = new.association_id and a.athlete_no = new.athlete_no
    ),
    0
  ) end;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.league_medals (
  target_league_id integer
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if not private.has_league_role(target_league_id, 'official') then
    raise exception 'Only an Official of the League can see its medals'
      using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
      'pool_length_m', l.pool_length_m,
      'athletes', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'athlete_no', t.athlete_no,
            'full_name', t.full_name,
            'gender', t.gender,
            'age_category_code', t.age_category_code,
            'run_time', t.run_time,
            'swim_time', t.swim_time,
            'bonus_points', t.bonus_points,
            'missing_age', t.missing_age,
            'roster_heat_closed', (
              select private.heat_is_closed(e.league_id, e.run_heat)
              from public.entry e
              where e.league_id = l.id and e.athlete_id = t.athlete_id
            )
          )
          order by t.full_name, t.athlete_no
        )
        from private.published_times(l.id) t
      ), '[]'::jsonb),
      'points_table', private.league_points_table(l.id)
    )
    from public.league l
    where l.id = target_league_id
  );
end;
$function$;

ALTER TABLE "public"."athlete"
  ADD CONSTRAINT "athlete_id_association_id_athlete_no_key" UNIQUE (id, association_id, athlete_no);

ALTER TABLE "public"."athlete"
  ADD CONSTRAINT "athlete_id_key" UNIQUE (id);

ALTER TABLE "public"."entry"
  ADD CONSTRAINT "entry_athlete_fkey" FOREIGN KEY (athlete_id, association_id, athlete_no) REFERENCES public.athlete(id, association_id, athlete_no);

ALTER TABLE "public"."position_capture"
  ADD CONSTRAINT "position_capture_athlete_check" CHECK (((athlete_no IS NULL) = (athlete_id IS NULL)));

ALTER TABLE "public"."position_capture"
  ADD CONSTRAINT "position_capture_athlete_fkey" FOREIGN KEY (athlete_id, association_id, athlete_no) REFERENCES public.athlete(id, association_id, athlete_no);

ALTER TABLE "public"."run_result"
  ADD CONSTRAINT "run_result_athlete_fkey" FOREIGN KEY (athlete_id, association_id, athlete_no) REFERENCES public.athlete(id, association_id, athlete_no);

ALTER TABLE "public"."swim_result"
  ADD CONSTRAINT "swim_result_athlete_fkey" FOREIGN KEY (athlete_id, association_id, athlete_no) REFERENCES public.athlete(id, association_id, athlete_no);

CREATE INDEX entry_athlete_idx ON public.entry USING btree (athlete_id);

CREATE INDEX position_capture_athlete_idx ON public.position_capture USING btree (athlete_id);

CREATE INDEX run_result_athlete_idx ON public.run_result USING btree (athlete_id);

CREATE INDEX swim_result_athlete_idx ON public.swim_result USING btree (athlete_id);

CREATE TRIGGER entry_set_athlete_id
  BEFORE INSERT OR UPDATE ON public.entry
  FOR EACH ROW
  EXECUTE FUNCTION private.set_athlete_id();

CREATE TRIGGER position_capture_set_athlete_id
  BEFORE INSERT OR UPDATE ON public.position_capture
  FOR EACH ROW
  EXECUTE FUNCTION private.set_athlete_id();

CREATE TRIGGER run_result_set_athlete_id
  BEFORE INSERT OR UPDATE ON public.run_result
  FOR EACH ROW
  EXECUTE FUNCTION private.set_athlete_id();

CREATE TRIGGER swim_result_set_athlete_id
  BEFORE INSERT OR UPDATE ON public.swim_result
  FOR EACH ROW
  EXECUTE FUNCTION private.set_athlete_id();

REVOKE ALL ON FUNCTION "private"."published_times"(integer) FROM PUBLIC;
