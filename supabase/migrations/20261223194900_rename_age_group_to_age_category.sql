-- Rename Age group to Age category (#53), the term GLOSSARY.md uses in both
-- sports. Only names change. Written by hand as renames, so every row stays
-- where it is. Old audit_log rows keep the words they were written with.

-- Columns. The primary keys that use them follow along.

alter table public.entry rename column age_group_code to age_category_code;
alter table public.points_table rename column age_group_code to age_category_code;
alter table public.points_table rename column age_group_label to age_category_label;
alter table public.medal_presentation rename column age_group_code to age_category_code;

-- Functions whose name or returned columns change. Those can't be replaced in
-- place, so they are dropped and made again, with their grants.

drop function public.latest_age_groups(integer, integer[]);

create function public.latest_age_categories(target_association_id integer, athlete_nos integer[])
returns table (athlete_no integer, age_category_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (e.athlete_no) e.athlete_no, e.age_category_code
  from public.entry e
  join public.league l on l.id = e.league_id
  where e.association_id = target_association_id
    and e.athlete_no = any (athlete_nos)
    and private.has_association_role(target_association_id)
  order by e.athlete_no, l.league_date desc, l.id desc;
$$;

revoke execute on function public.latest_age_categories(integer, integer[]) from public, anon;
grant execute on function public.latest_age_categories(integer, integer[]) to authenticated;

drop function private.published_times(integer);

create function private.published_times(target_league_id integer)
returns table (
  athlete_no integer,
  full_name text,
  gender public.gender,
  age_category_code text,
  run_time text,
  swim_time text,
  bonus_points numeric,
  missing_age boolean
)
language sql
stable
set search_path = ''
as $$
  select e.athlete_no, a.full_name, a.gender, e.age_category_code,
    run.run_time, swim.swim_time, bonus.bonus_points,
    coalesce(bonus.missing_age, false)
  from public.entry e
  join public.athlete a
    on a.association_id = e.association_id and a.athlete_no = e.athlete_no
  left join lateral (
    select rr.run_time
    from public.run_result rr
    join public.league_race r
      on r.league_id = rr.league_id and r.run_heat = rr.run_heat
    where rr.league_id = e.league_id
      and rr.athlete_no = e.athlete_no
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
      and sr.athlete_no = e.athlete_no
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
$$;

revoke execute on function private.published_times(integer) from public, anon, authenticated;

-- Functions that only use the names inside. Postgres stores a function's body as
-- text, so a rename doesn't reach it.

create or replace function public.check_in_late_entry(
  target_league_id integer,
  target_athlete_no integer,
  target_run_heat integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_association_id integer;
  age_category text;
  entered_heat integer;
begin
  if not private.has_league_role(target_league_id, 'caller') then
    raise exception 'Only a Caller of this league can add a Late entry on check-in'
      using errcode = '42501';
  end if;
  if private.heat_is_closed(target_league_id, target_run_heat) then
    raise exception 'Heat % is closed', target_run_heat using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.entry
    where league_id = target_league_id and run_heat = target_run_heat
  ) then
    raise exception 'Heat % has no one on the Start list', target_run_heat
      using errcode = '22023';
  end if;

  select association_id into target_association_id
  from public.league where id = target_league_id;
  if not exists (
    select 1 from public.athlete
    where association_id = target_association_id and athlete_no = target_athlete_no
  ) then
    raise exception 'Athlete % is not an athlete of this association', target_athlete_no
      using errcode = '22023';
  end if;

  select run_heat into entered_heat
  from public.entry
  where league_id = target_league_id and athlete_no = target_athlete_no;
  if entered_heat is not null then
    raise exception '#% is already on the Start list in heat %', target_athlete_no, entered_heat
      using errcode = '23505';
  end if;

  select g.age_category_code into age_category
  from public.latest_age_categories(target_association_id, array[target_athlete_no]) g;
  if age_category is null then
    raise exception '#% has no earlier entry to take an age category from. Ask an Official to add them.', target_athlete_no
      using errcode = '22023';
  end if;

  insert into public.entry (league_id, athlete_no, run_heat, age_category_code)
  values (target_league_id, target_athlete_no, target_run_heat, age_category);

  insert into public.call_room_check_in (league_id, athlete_no, run_heat)
  values (target_league_id, target_athlete_no, target_run_heat);
end;
$$;

create or replace function private.league_points_table(target_league_id integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'gender', p.gender,
        'age_category_code', p.age_category_code,
        'age_category_label', p.age_category_label,
        'sort_order', p.sort_order,
        'run_base_time', p.run_base_time,
        'run_points_per_second', p.run_points_per_second,
        'swim_distance_m', p.swim_distance_m,
        'swim_base_time', p.swim_base_time,
        'swim_points_per_second', p.swim_points_per_second,
        'short_course_seconds_per_turn', p.short_course_seconds_per_turn
      )
      order by p.gender, p.sort_order
    )
    from public.points_table p
    join public.league l on l.id = target_league_id
    where p.effective_from = (
      select max(p2.effective_from) from public.points_table p2
      where p2.effective_from <= l.league_date
    )
  ), '[]'::jsonb);
$$;

create or replace function public.league_results(slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'league_id', l.id,
    'name', l.name,
    'association_name', a.name,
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
  join public.association a on a.id = l.association_id
  where l.results_slug = slug and l.visibility <> 'private';
$$;

create or replace function public.league_medals(target_league_id integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
            'missing_age', t.missing_age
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
$$;
