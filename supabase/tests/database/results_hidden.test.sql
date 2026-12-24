-- Hiding an Association's results, and who may change that or be featured (#93).
--
-- Association A (an Admin, and an Official on League 911) has a Public, a
-- Protected and a Private League. Association B is there to stay visible.

begin;
create extension if not exists pgtap with schema extensions;

select plan(35);

-- Before the fixtures: the Association the migrations made.
select results_eq(
  $$ select results_hidden, may_be_featured from association where name = 'Gauteng North Biathlon' $$,
  $$ values (false, true) $$,
  'an Association from before the switches is visible and may be featured'
);

-- Hide the local seed data so it can't be featured.
update league set visibility = 'private', results_slug = null;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@hidden.test'),
  ('00000000-0000-0000-0000-0000000000f1', 'official@hidden.test'),
  ('00000000-0000-0000-0000-00000000000c', 'newcomer@hidden.test');

insert into association (id, name, sport) overriding system value values
  (911, 'Hidden Association A', 'biathlon'),
  (912, 'Hidden Association B', 'biathlon');

insert into organization_member (organization_id, user_id, is_admin)
select o.id, m.user_id::uuid, m.is_admin
from (values
  ('00000000-0000-0000-0000-00000000000a', true),
  ('00000000-0000-0000-0000-0000000000f1', false)
) as m (user_id, is_admin)
join organization o on o.association_id = 911;

insert into league (id, name, league_date, season, association_id, visibility, results_slug)
overriding system value values
  (911, 'Public One', current_date - 1, 2027, 911, 'public', 'hidden-public-one'),
  (912, 'Protected One', current_date - 1, 2027, 911, 'protected', 'Hiddenhiddenhiddenhidden1'),
  (913, 'Private One', current_date - 5, 2027, 911, 'private', null),
  (914, 'Other One', current_date - 9, 2027, 912, 'public', 'hidden-other-one');

insert into league_team_member (league_id, user_id, role) values
  (911, '00000000-0000-0000-0000-0000000000f1', 'official');

insert into athlete (association_id, athlete_no, first_name, last_name, gender) values
  (911, 90901, 'Ada', 'Fictional', 'F');
insert into entry (league_id, athlete_no, run_heat, swim_heat, swim_lane, age_category_code) values
  (911, 90901, 1, 1, 1, 'U13'),
  (912, 90901, 1, 1, 1, 'U13');
insert into swim_result (league_id, athlete_no, event_no, heat, lane, swim_time, status, source) values
  (911, 90901, 1, 1, 1, '00:40.00', 'ok', 'import'),
  (912, 90901, 1, 1, 1, '00:41.00', 'ok', 'import');

-- What anyone gets at each address while nothing is hidden.
create temporary table shown as
  select slug, public.league_results(slug) as results
  from (values ('hidden-public-one'), ('Hiddenhiddenhiddenhidden1')) as s (slug);
grant select on shown to anon, authenticated;

select results_eq(
  $$ select results ->> 'name', results -> 'athletes' -> 0 ->> 'swim_time' from shown order by 1 $$,
  $$ values ('Protected One', '00:41.00'), ('Public One', '00:40.00') $$,
  'a new Association''s Public and Protected results are visible'
);

---------------------------------------------------------------------------
-- A new Association can't be featured until the maintainer switches it on.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
create temporary table created on commit drop as
  select public.create_association('Newcomer Association', 'biathlon', true) as id;
insert into league (name, league_date, season, association_id, visibility, results_slug)
  select 'Newcomer One', current_date, 2027, id, 'public', 'hidden-newcomer-one' from created;

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is_empty(
  $$ select * from public.featured_league() $$,
  'a Public League of a new Association is not featured'
);
select is(
  (select public.league_results('hidden-newcomer-one') ->> 'name'),
  'Newcomer One',
  'but its results are visible'
);

reset role;
update association set may_be_featured = true where id = 912;
set local role anon;
select is(
  (select results_slug from public.featured_league()),
  'hidden-other-one',
  'a League of an Association that may be featured wins from later ones of those that may not'
);

reset role;
update association set may_be_featured = true where id = 911;
set local role anon;
select is(
  (select results_slug from public.featured_league()),
  'hidden-public-one',
  'switching an Association on makes its latest Public League count'
);

---------------------------------------------------------------------------
-- Hidden: nothing for anyone, whatever the Visibility.
---------------------------------------------------------------------------

reset role;
update association set results_hidden = true where id = 911;

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  (select public.league_results('hidden-public-one')),
  null, 'hidden: a Public League returns nothing to someone signed out'
);
select is(
  (select public.league_results('Hiddenhiddenhiddenhidden1')),
  null, 'hidden: a Protected League returns nothing to someone signed out'
);
select is(
  (select public.league_results('hidden-other-one') ->> 'name'),
  'Other One', 'another Association''s results stay visible'
);
select is(
  (select results_slug from public.featured_league()),
  'hidden-other-one',
  'a hidden Association is never featured, even when it may be'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is(
  (select public.league_results('hidden-public-one')),
  null, 'hidden: a Public League returns nothing to someone signed in'
);
select is(
  (select public.league_results('Hiddenhiddenhiddenhidden1')),
  null, 'hidden: a Protected League returns nothing to someone signed in'
);

---------------------------------------------------------------------------
-- Its Members keep the Race day screens and League settings.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f1", "role": "authenticated", "email": "official@hidden.test"}';
select is(
  (select public.league_results('hidden-public-one')),
  null, 'hidden: the public results return nothing to its own Official either'
);
select results_eq(
  $$ select name from league where id = 911 $$,
  $$ values ('Public One') $$,
  'hidden: the Official still reads their League'
);
select results_eq(
  $$ select athlete_no from entry where league_id = 911 $$,
  $$ values (90901) $$,
  'hidden: the Official still reads its Start list'
);
select is(
  (select public.league_medals(911) -> 'athletes' -> 0 ->> 'swim_time'),
  '00:40.00', 'hidden: the Medals screen still has its times'
);
select lives_ok(
  $$ insert into league_race (league_id, run_heat, started_at, device_id) values (911, 1, now(), 'dev') $$,
  'hidden: the Official still starts a heat'
);
select lives_ok(
  $$ select public.set_pool_length(911, 50) $$,
  'hidden: the Official still changes a League setting'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated", "email": "admin@hidden.test"}';
select results_eq(
  $$ update league set visibility = 'public', results_slug = 'hidden-was-private' where id = 913 returning id $$,
  $$ values (913) $$,
  'hidden: an Admin still changes a League''s Visibility'
);
select is(
  (select public.league_results('hidden-was-private')),
  null, 'hidden: a League made Public meanwhile returns nothing either'
);

---------------------------------------------------------------------------
-- Nobody changes the switches from the browser.
---------------------------------------------------------------------------

select throws_ok(
  $$ update association set results_hidden = false where id = 911 $$,
  '42501', null, 'an Admin can''t show their Association''s results again'
);
select throws_ok(
  $$ update association set may_be_featured = false where id = 911 $$,
  '42501', null, 'an Admin can''t change whether their Association may be featured'
);
select throws_ok(
  $$ insert into association (name, sport, may_be_featured) values ('Direct Insert', 'biathlon', true) $$,
  '42501', null, 'an Admin can''t insert an Association that may be featured'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f1", "role": "authenticated"}';
select throws_ok(
  $$ update association set results_hidden = false where id = 911 $$,
  '42501', null, 'an Official can''t change results_hidden'
);
select throws_ok(
  $$ update association set may_be_featured = false where id = 911 $$,
  '42501', null, 'an Official can''t change may_be_featured'
);

-- An Admin of another Association.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok(
  $$ update association set results_hidden = true where id = 912 $$,
  '42501', null, 'an Admin can''t hide another Association''s results'
);
select throws_ok(
  $$ update association set may_be_featured = false where id = 912 $$,
  '42501', null, 'an Admin can''t change whether another Association may be featured'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ update association set results_hidden = false where id = 911 $$,
  '42501', null, 'someone signed out can''t change results_hidden'
);
select throws_ok(
  $$ update association set may_be_featured = true where id = 911 $$,
  '42501', null, 'someone signed out can''t change may_be_featured'
);
select throws_ok(
  $$ select results_hidden, may_be_featured from association $$,
  '42501', null, 'someone signed out can''t read the switches'
);

---------------------------------------------------------------------------
-- Switched off again, everything is back where it was.
---------------------------------------------------------------------------

reset role;
-- Undo what the Official changed above.
update league set pool_length_m = 25 where id = 911;
delete from league_race where league_id = 911;

select results_eq(
  $$ select id, visibility::text, results_slug from league where id in (911, 912) order by id $$,
  $$ values (911, 'public', 'hidden-public-one'), (912, 'protected', 'Hiddenhiddenhiddenhidden1') $$,
  'hiding leaves each League''s Visibility and address alone'
);

update association set results_hidden = false where id = 911;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is_empty(
  $$ select slug from shown where public.league_results(slug) is distinct from results $$,
  'visible again: the same results at the same addresses'
);
select is(
  (select count(*)::int from shown), 2, 'for both the Public and the Protected League'
);
select is(
  (select results_slug from public.featured_league()),
  'hidden-public-one',
  'visible again: its League can be featured again'
);

reset role;
update association set may_be_featured = false;
set local role anon;
select is_empty(
  $$ select * from public.featured_league() $$,
  'nothing is featured when no Association may be'
);

select * from finish();
rollback;
