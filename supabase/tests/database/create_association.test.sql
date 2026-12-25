-- Signing up creates an Association (#30).
--
-- Any signed-in user can create an Association and becomes its only
-- Association Admin and Organization Admin (#97). They choose its Sport and accept responsibility for its athletes'
-- personal information, and both are stored (#94). Nobody can make themselves a
-- Member or Admin of an Association that already exists.

begin;
create extension if not exists pgtap with schema extensions;

select plan(26);

-- Before the fixtures: the Association that was there before Sports were.
select results_eq(
  $$ select sport::text, responsibility_accepted_by, responsibility_accepted_at
     from association where name = 'Gauteng North Biathlon' $$,
  $$ values ('biathlon', null::uuid, null::timestamptz) $$,
  'an Association from before Sports is Biathlon, with no record of a tick'
);

-- Fixtures, written as the table owner so RLS doesn't apply.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin-a@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'newcomer@example.com');

insert into association (id, name, sport) overriding system value values
  (901, 'Association A', 'biathlon');

insert into organization_member (organization_id, user_id, is_admin)
select o.id, m.user_id::uuid, m.is_admin
from (values
  (901, '00000000-0000-0000-0000-00000000000a', true)
) as m (association_id, user_id, is_admin)
join organization o using (association_id);

---------------------------------------------------------------------------
-- A user with no membership creates an Association and becomes its Admin.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';

select throws_ok(
  $$ select public.create_association('  ', 'biathlon', true) $$,
  '22023', 'An association needs a name',
  'an Association needs a name'
);
select throws_ok(
  $$ select public.create_association('No Sport', null, true) $$,
  '22023', 'An association needs a sport',
  'an Association needs a Sport'
);
select throws_ok(
  $$ select public.create_association('Wrong Sport', 'triathlon', true) $$,
  '22P02', null,
  'the Sport is Biathlon or Cross-country'
);
select throws_ok(
  $$ select public.create_association('No Tick', 'biathlon', false) $$,
  '22023', 'Accept responsibility for the athletes'' personal information',
  'an Association needs the tick'
);
select throws_ok(
  $$ select public.create_association('Unknown Tick', 'biathlon', null) $$,
  '22023', 'Accept responsibility for the athletes'' personal information',
  'a missing tick is refused like an empty one'
);

create temporary table created on commit drop as
  select public.create_association('  Association C  ', 'cross_country', true) as id;

select results_eq(
  $$ select name from association where id = (select id from created) $$,
  $$ values ('Association C') $$,
  'the creator can read the new Association, its name trimmed'
);
select results_eq(
  $$ select sport::text, responsibility_accepted_by, responsibility_accepted_at
     from association where id = (select id from created) $$,
  $$ values ('cross_country', '00000000-0000-0000-0000-00000000000c'::uuid, now()) $$,
  'the Sport, who ticked the box and when are stored with it'
);
select results_eq(
  $$ select m.user_id, m.is_admin from organization_member m join organization o on o.id = m.organization_id where o.association_id = (select id from created) $$,
  $$ values ('00000000-0000-0000-0000-00000000000c'::uuid, true) $$,
  'the creator is the new Association''s only Member, and its Organization Admin'
);
select results_eq(
  $$ select user_id from association_admin where association_id = (select id from created) $$,
  $$ values ('00000000-0000-0000-0000-00000000000c'::uuid) $$,
  'and its only Association Admin'
);
select lives_ok(
  $$ insert into league (name, league_date, season, association_id) select 'First League', '2026-01-01', 2026, id from created $$,
  'as its Admin, the creator can create a League in it'
);
select results_eq(
  $$ select name from organization where association_id = (select id from created) $$,
  $$ values ('Association C') $$,
  'the new Association has one Organization with the same name'
);
select results_eq(
  $$ select l.name, o.name from league l join organization o on o.id = l.organization_id $$,
  $$ values ('First League', 'Association C') $$,
  'which hosts the new League'
);

---------------------------------------------------------------------------
-- Not even its Admin can change what was chosen and accepted.
---------------------------------------------------------------------------

select throws_ok(
  $$ update association set sport = 'biathlon' where id = (select id from created) $$,
  '42501', null, 'an Admin can''t change their Association''s Sport'
);
select throws_ok(
  $$ update association set responsibility_accepted_by = '00000000-0000-0000-0000-00000000000a' where id = (select id from created) $$,
  '42501', null, 'an Admin can''t change who accepted responsibility'
);

---------------------------------------------------------------------------
-- They can't make themselves a Member or Admin of an existing Association.
---------------------------------------------------------------------------

select throws_ok(
  $$ insert into organization_member (organization_id, user_id, is_admin) values (901, '00000000-0000-0000-0000-00000000000c', false) $$,
  '42501', null, 'a user can''t make themselves a Member of an existing Association'
);
select throws_ok(
  $$ insert into organization_member (organization_id, user_id, is_admin) values (901, '00000000-0000-0000-0000-00000000000c', true) $$,
  '42501', null, 'a user can''t make themselves an Admin of an existing Association'
);
select throws_ok(
  $$ insert into association (name, sport) values ('Direct Insert', 'biathlon') $$,
  '42501', null, 'Associations are only created through create_association'
);

select throws_ok(
  $$ update organization_member set is_admin = true, organization_id = 901 where user_id = '00000000-0000-0000-0000-00000000000c' $$,
  '42501', null, 'a user can''t move their own membership to another Association'
);

---------------------------------------------------------------------------
-- An existing Admin can still create another Association.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select lives_ok(
  $$ select public.create_association('Association D', 'biathlon', true) $$,
  'a Member of an Association can create another one'
);
select results_eq(
  $$ select a.name, m.is_admin from association a join organization o on o.association_id = a.id join organization_member m on m.organization_id = o.id order by a.name $$,
  $$ values ('Association A', true), ('Association D', true) $$,
  'they are Admin of both'
);

---------------------------------------------------------------------------
-- Anonymous users can't create Associations.
---------------------------------------------------------------------------

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select throws_ok(
  $$ select public.create_association('Association E', 'biathlon', true) $$,
  '42501', null, 'anonymous users can''t create an Association'
);
select throws_ok(
  $$ update association set sport = 'cross_country' where id = 901 $$,
  '42501', null, 'anonymous users can''t change an Association''s Sport'
);

reset role;

select results_eq(
  $$ select o.association_id, m.is_admin from organization_member m join organization o on o.id = m.organization_id where m.user_id = '00000000-0000-0000-0000-00000000000c' $$,
  $$ select id, true from association where name = 'Association C' $$,
  'the newcomer is still only a Member of their own Association'
);
select is(
  (select count(*)::integer from organization_member m join organization o on o.id = m.organization_id where o.association_id = 901),
  1,
  'Association A still has only its original Admin'
);

---------------------------------------------------------------------------
-- When the Organization can't be made, neither is the Association.
---------------------------------------------------------------------------

alter table organization add constraint refuse_f check (name <> 'Association F');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
do $$
begin
  perform public.create_association('Association F', 'biathlon', true);
exception when check_violation then
  null;
end;
$$;
reset role;

select is_empty(
  $$ select 1 from association where name = 'Association F' $$,
  'signing up creates the Association and its Organization together, or neither'
);

select * from finish();
rollback;
