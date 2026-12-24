SET local check_function_bodies = off;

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
            'roster_heat_closed', exists (
              select 1
              from public.entry e
              join public.league_race r
                on r.league_id = e.league_id and r.run_heat = e.run_heat
              where e.league_id = l.id
                and e.athlete_no = t.athlete_no
                and r.closed_at is not null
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
