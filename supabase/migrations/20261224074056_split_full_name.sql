-- Store first and last names apart (#61). Written by hand, because the
-- generated migration drops full_name with every name in it. Here each name is
-- split first, and reads the same afterwards apart from extra spaces.
--
-- The split of a name with three or more words is a guess. The data move lists
-- those for the maintainer to check (ADR 0009).

create function private.split_full_name(
  full_name text,
  out first_name text,
  out last_name text
)
language sql
immutable
set search_path = ''
as $$
  select
    array_to_string(words[:last_name_at - 1], ' '),
    array_to_string(words[last_name_at:], ' ')
  from (
    select array_remove(
      regexp_split_to_array(
        full_name,
        '[ \t\n\v\f\r\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+'
      ),
      ''
    ) as words
  ) as split
  cross join lateral (
    select coalesce(
      min(i) filter (
        where i > 1
          and lower(words[i]) in ('van', 'von', 'de', 'du', 'da', 'dos', 'le', 'la', 'janse', 'jansen')
      ),
      greatest(cardinality(words), 2)
    ) as last_name_at
    from generate_subscripts(words, 1) as i
  ) as found;
$$;

revoke execute on function private.split_full_name(text) from public;

alter table public.athlete add column first_name text;
alter table public.athlete add column last_name text;

update public.athlete a
set (first_name, last_name) = (
  select s.first_name, s.last_name from private.split_full_name(a.full_name) s
);

alter table public.athlete alter column first_name set not null;
alter table public.athlete alter column last_name set not null;

-- An ordinary column can't become a generated one, so full_name is made again.
-- Its grants go with it.
alter table public.athlete drop column full_name;
alter table public.athlete add column full_name text not null
  generated always as (trim(first_name || ' ' || last_name)) stored;

grant insert (first_name, last_name) on public.athlete to authenticated;
grant update (first_name, last_name) on public.athlete to authenticated;
