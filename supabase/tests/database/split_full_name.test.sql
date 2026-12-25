-- First and last names are stored apart, and the Full name is worked out from
-- them (#61, "Full name" in GLOSSARY.md).
--
-- Association 961 has an Admin and an Official on League 961.

begin;
create extension if not exists pgtap with schema extensions;

select plan(32);

-- The same cases as lib/import/full-name.test.ts. Add a new one to both.
create temporary table split_case (
  id integer generated always as identity,
  full_name text,
  first_name text,
  last_name text
);
insert into split_case (full_name, first_name, last_name) values
  -- Two words
  ('Ada Fictional', 'Ada', 'Fictional'),
  -- A last name with a known prefix
  ('Ada van der Fictional', 'Ada', 'van der Fictional'),
  -- Anything else with three or more words
  ('Ada Mae Fictional', 'Ada Mae', 'Fictional'),
  ('Ada Mae Bea Fictional', 'Ada Mae Bea', 'Fictional'),
  -- One word
  ('Ada', 'Ada', ''),
  -- Every known prefix
  ('Ada Mae van Fictional', 'Ada Mae', 'van Fictional'),
  ('Ada Mae von Fictional', 'Ada Mae', 'von Fictional'),
  ('Ada Mae de Fictional', 'Ada Mae', 'de Fictional'),
  ('Ada Mae du Fictional', 'Ada Mae', 'du Fictional'),
  ('Ada Mae da Fictional', 'Ada Mae', 'da Fictional'),
  ('Ada Mae dos Fictional', 'Ada Mae', 'dos Fictional'),
  ('Ada Mae le Fictional', 'Ada Mae', 'le Fictional'),
  ('Ada Mae la Fictional', 'Ada Mae', 'la Fictional'),
  ('Ada Mae janse Fictional', 'Ada Mae', 'janse Fictional'),
  ('Ada Mae jansen Fictional', 'Ada Mae', 'jansen Fictional'),
  -- The first prefix counts, in any mix of capitals, which stay
  ('Ada Janse van Fictional', 'Ada', 'Janse van Fictional'),
  ('ADA MAE VAN DER FICTIONAL', 'ADA MAE', 'VAN DER FICTIONAL'),
  ('ada Mae vAn fictional', 'ada Mae', 'vAn fictional'),
  -- A prefix only counts as a whole word, after the first word
  ('Van Mae Fictional', 'Van Mae', 'Fictional'),
  ('La Fictional', 'La', 'Fictional'),
  ('Ada Vanessa Fictional', 'Ada Vanessa', 'Fictional'),
  ('Ada Mae van', 'Ada Mae', 'van'),
  -- Extra spaces go, a non-breaking one from a spreadsheet included
  (E'  Ada   Mae \t Fictional ', 'Ada Mae', 'Fictional'),
  (U&'Ada\00a0van\00a0 der Fictional\00a0', 'Ada', 'van der Fictional'),
  ('   ', '', '');

select results_eq(
  format('select first_name, last_name from private.split_full_name(%L)', full_name),
  format('values (%L, %L)', first_name, last_name),
  format('splits "%s"', full_name)
) from split_case order by id;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000096101', 'admin@names.test'),
  ('00000000-0000-0000-0000-000000096102', 'official@names.test');

insert into association (id, name, sport) overriding system value values
  (961, 'Names Association', 'biathlon');

insert into association_admin (association_id, user_id) values
  (961, '00000000-0000-0000-0000-000000096101');

insert into organization_member (organization_id, user_id, is_admin)
select o.id, m.user_id::uuid, m.is_admin
from (values
  (961, '00000000-0000-0000-0000-000000096101', true),
  (961, '00000000-0000-0000-0000-000000096102', false)
) as m (association_id, user_id, is_admin)
join organization o using (association_id);

insert into league (id, name, league_date, season, association_id) overriding system value values
  (961, 'Names League', '2026-01-01', 2026, 961);

insert into league_team_member (league_id, user_id, role) values
  (961, '00000000-0000-0000-0000-000000096102', 'official');

---------------------------------------------------------------------------
-- The migration stored every name by its split, so each still reads the same,
-- apart from extra spaces.
---------------------------------------------------------------------------

insert into athlete (association_id, athlete_no, first_name, last_name, gender)
select 961, 90000 + c.id, s.first_name, s.last_name, 'F'
from split_case c, private.split_full_name(c.full_name) s;

select results_eq(
  $$ select athlete_no, full_name from athlete where association_id = 961 order by athlete_no $$,
  $$ select 90000 + id, trim(regexp_replace(translate(full_name, U&'\00a0', ' '), '\s+', ' ', 'g')) from split_case order by id $$,
  'a split name still reads as the full name, without the extra spaces'
);

---------------------------------------------------------------------------
-- The Full name can't be written directly.
---------------------------------------------------------------------------

select throws_ok(
  $$ update athlete set full_name = 'Bea Invented' where association_id = 961 and athlete_no = 90001 $$,
  '428C9', null, 'the full name can''t be changed directly, whoever asks'
);
select throws_ok(
  $$ insert into athlete (association_id, athlete_no, first_name, last_name, full_name, gender) values (961, 90101, 'Bea', 'Invented', 'Bea Invented', 'F') $$,
  '428C9', null, 'the full name can''t be given for a new athlete, whoever asks'
);

set local role anon;
select throws_ok(
  $$ select * from private.split_full_name('Ada Fictional') $$,
  '42501', null, 'signed out, nobody splits a name'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000096102", "email": "official@names.test", "role": "authenticated"}';
select throws_ok(
  $$ select * from private.split_full_name('Ada Fictional') $$,
  '42501', null, 'signed in, nobody splits a name in the database either'
);
select lives_ok(
  $$ insert into athlete (association_id, athlete_no, first_name, last_name, gender) values (961, 90101, 'Bea', 'Invented', 'F') $$,
  'an Official adds an athlete by first and last name'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000096101", "email": "admin@names.test", "role": "authenticated"}';
select results_eq(
  $$ update athlete set last_name = 'Madeup' where association_id = 961 and athlete_no = 90101 returning full_name $$,
  $$ values ('Bea Madeup') $$,
  'the full name follows a changed last name'
);

reset role;

select * from finish();
rollback;
