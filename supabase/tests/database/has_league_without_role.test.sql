-- Whether an address names a League that is hidden from who asks (#140), which
-- is what tells "No access" from not found (ADR 0004).
--
-- Association 991 has two Organizations: Fictional High (9911) and Imaginary
-- Club (9912) each host a "League 1" on the same date, so the two have the same
-- address name. Fictional High also hosts "Moved League", whose date was changed
-- after its address was made, and which had another address before (#103).
-- "member" belongs to Fictional High and is on no team, and "club-member" is the
-- same in Imaginary Club. "placer" is on the team of Fictional High's League 1,
-- "former" was on it, "high-admin" is Admin of Fictional High, and
-- "association-admin" is a Member of nothing.
-- Association 992 has a Member and a League of its own. "nobody" belongs to
-- nothing.

begin;
create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000099101', 'member@no-role.test'),
  ('00000000-0000-0000-0000-000000099102', 'placer@no-role.test'),
  ('00000000-0000-0000-0000-000000099103', 'former@no-role.test'),
  ('00000000-0000-0000-0000-000000099104', 'high-admin@no-role.test'),
  ('00000000-0000-0000-0000-000000099105', 'association-admin@no-role.test'),
  ('00000000-0000-0000-0000-000000099106', 'club-member@no-role.test'),
  ('00000000-0000-0000-0000-000000099201', 'other-member@no-role.test'),
  ('00000000-0000-0000-0000-000000099301', 'nobody@no-role.test');

insert into association (id, name, sport) overriding system value values
  (991, 'No Role Association', 'biathlon'),
  (992, 'Other No Role Association', 'biathlon');

-- Swapped for ones with known ids.
delete from organization where association_id in (991, 992);
insert into organization (id, association_id, name) overriding system value values
  (9911, 991, 'Fictional High'),
  (9912, 991, 'Imaginary Club'),
  (9921, 992, 'Pretend Academy');

insert into association_admin (association_id, user_id) values
  (991, '00000000-0000-0000-0000-000000099105');

insert into organization_member (organization_id, user_id, is_admin) values
  (9911, '00000000-0000-0000-0000-000000099101', false),
  (9911, '00000000-0000-0000-0000-000000099102', false),
  (9911, '00000000-0000-0000-0000-000000099103', false),
  (9911, '00000000-0000-0000-0000-000000099104', true),
  (9912, '00000000-0000-0000-0000-000000099106', false),
  (9921, '00000000-0000-0000-0000-000000099201', false);

insert into league
  (id, association_id, organization_id, name, league_date, season, visibility)
overriding system value values
  (9911, 991, 9911, 'League 1', '2027-03-06', 2027, 'private'),
  (9912, 991, 9911, 'Moved League', '2027-04-03', 2027, 'public'),
  (9913, 991, 9912, 'League 1', '2027-03-06', 2027, 'public'),
  (9921, 992, 9921, 'Academy League', '2027-05-08', 2027, 'public');
update league set league_date = '2027-04-10' where id = 9912;
insert into old_address (association_id, organization_id, league_id, address_name) values
  (991, 9911, 9912, 'once-2027-04-03');

insert into league_team_member (league_id, user_id, role) values
  (9911, '00000000-0000-0000-0000-000000099102', 'placer'),
  (9911, '00000000-0000-0000-0000-000000099103', 'official');
update league_team_member set ended_at = now()
where user_id = '00000000-0000-0000-0000-000000099103';

---------------------------------------------------------------------------
-- A Member without any Role.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099101", "role": "authenticated"}';

-- select *, so a column added to the function later fails here.
select results_eq(
  $$ select * from has_league_without_role(9911, 'league-1-2027-03-06') $$,
  $$ values (true) $$,
  'a Member without a Role gets yes for the address name of a League, and nothing else'
);
select is(
  has_league_without_role(9912, 'league-1-2027-03-06'), true,
  'a Member gets yes for a League of another Organization in their Association'
);
select is(
  has_league_without_role(9911, 'leage-1-2027-03-06'), false,
  'a mistyped address name with the date of a League gets no'
);
select is(
  has_league_without_role(9911, 'moved-league-2027-04-03'), true,
  'a League whose date was changed gets yes for its address name, which keeps the old date'
);
select is(
  has_league_without_role(9911, 'moved-league-2027-04-10'), false,
  'its new date in the address name gets no'
);
select is(
  has_league_without_role(9911, 'once-2027-04-03'), false,
  'an old address name of a League gets no'
);
select is(
  has_league_without_role(9912, 'moved-league-2027-04-03'), false,
  'a League''s address name under another Organization gets no'
);
select is(
  has_league_without_role(9911, null), false,
  'no address name gets no'
);
select is(
  has_league_without_role(9921, 'academy-league-2027-05-08'), false,
  'a Member gets no for a League of another Association'
);
select is_empty($$ select 1 from league $$, 'a Member without a Role still can''t read a League');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099106", "role": "authenticated"}';
select is(
  has_league_without_role(9911, 'league-1-2027-03-06'), true,
  'a Member of the other Organization gets yes too'
);

---------------------------------------------------------------------------
-- A Role on a League turns its answer into no.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099102", "role": "authenticated"}';
select is(
  has_league_without_role(9911, 'league-1-2027-03-06'), false,
  'a Placer gets no for the League they are on the team of'
);
select is(
  has_league_without_role(9912, 'league-1-2027-03-06'), true,
  'a Placer gets yes for the League with the same address name at another Organization'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099103", "role": "authenticated"}';
select is(
  has_league_without_role(9911, 'league-1-2027-03-06'), true,
  'someone taken off a team gets yes for that League'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099104", "role": "authenticated"}';
select is(
  has_league_without_role(9911, 'league-1-2027-03-06'), false,
  'an Organization Admin gets no for their own League'
);
select is(
  has_league_without_role(9912, 'league-1-2027-03-06'), true,
  'an Organization Admin gets yes for another Organization''s League'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099105", "role": "authenticated"}';
select is(
  has_league_without_role(9911, 'league-1-2027-03-06'), false,
  'an Association Admin has a Role on every League, so gets no'
);
select is(
  has_league_without_role(9921, 'academy-league-2027-05-08'), false,
  'an Association Admin gets no for a League of another Association'
);

---------------------------------------------------------------------------
-- Everyone else gets no, whether or not the League exists.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099201", "role": "authenticated"}';
select is(
  has_league_without_role(9911, 'league-1-2027-03-06'), false,
  'a Member of another Association gets no for a League that exists'
);
select is(
  has_league_without_role(9911, 'no-such-league-2027-03-06'), false,
  'a Member of another Association gets no for a League that doesn''t exist'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000099301", "role": "authenticated"}';
select is(
  has_league_without_role(9911, 'league-1-2027-03-06'), false,
  'someone who belongs to nothing gets no'
);

-- As the API sees a session without a user.
set local request.jwt.claims = '{"role": "authenticated"}';
select is(
  has_league_without_role(9911, 'league-1-2027-03-06'), false,
  'a session without a user gets no'
);

reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select has_league_without_role(9911, 'league-1-2027-03-06') $$,
  '42501', null, 'someone who is signed out can''t call it'
);
select throws_ok(
  $$ select has_league_without_role(9911, 'no-such-league-2027-03-06') $$,
  '42501', null, 'someone who is signed out can''t call it for a League that doesn''t exist either'
);

reset role;

select * from finish();
rollback;
