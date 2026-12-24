-- Signing up creates an Association (#30).
--
-- Any signed-in user can create an Association and becomes its only
-- Admin. Nobody can make themselves a Member or Admin of an Association
-- that already exists.

begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

-- Fixtures, written as the table owner so RLS doesn't apply.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin-a@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'newcomer@example.com');

insert into association (id, name) overriding system value values
  (901, 'Association A');

insert into association_member (association_id, user_id, is_admin) values
  (901, '00000000-0000-0000-0000-00000000000a', true);

---------------------------------------------------------------------------
-- A user with no membership creates an Association and becomes its Admin.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';

select throws_ok(
  $$ select public.create_association('  ') $$,
  '22023', 'An association needs a name',
  'an Association needs a name'
);

create temporary table created on commit drop as
  select public.create_association('  Association C  ') as id;

select results_eq(
  $$ select name from association where id = (select id from created) $$,
  $$ values ('Association C') $$,
  'the creator can read the new Association, its name trimmed'
);
select results_eq(
  $$ select user_id, is_admin from association_member where association_id = (select id from created) $$,
  $$ values ('00000000-0000-0000-0000-00000000000c'::uuid, true) $$,
  'the creator is the new Association''s only Member, and its Admin'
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
-- They can't make themselves a Member or Admin of an existing Association.
---------------------------------------------------------------------------

select throws_ok(
  $$ insert into association_member (association_id, user_id, is_admin) values (901, '00000000-0000-0000-0000-00000000000c', false) $$,
  '42501', null, 'a user can''t make themselves a Member of an existing Association'
);
select throws_ok(
  $$ insert into association_member (association_id, user_id, is_admin) values (901, '00000000-0000-0000-0000-00000000000c', true) $$,
  '42501', null, 'a user can''t make themselves an Admin of an existing Association'
);
select throws_ok(
  $$ insert into association (name) values ('Direct Insert') $$,
  '42501', null, 'Associations are only created through create_association'
);

select throws_ok(
  $$ update association_member set is_admin = true, association_id = 901 where user_id = '00000000-0000-0000-0000-00000000000c' $$,
  '42501', null, 'a user can''t move their own membership to another Association'
);

---------------------------------------------------------------------------
-- An existing Admin can still create another Association.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select lives_ok(
  $$ select public.create_association('Association D') $$,
  'a Member of an Association can create another one'
);
select results_eq(
  $$ select a.name, m.is_admin from association a join association_member m on m.association_id = a.id order by a.name $$,
  $$ values ('Association A', true), ('Association D', true) $$,
  'they are Admin of both'
);

---------------------------------------------------------------------------
-- Anonymous users can't create Associations.
---------------------------------------------------------------------------

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select throws_ok(
  $$ select public.create_association('Association E') $$,
  '42501', null, 'anonymous users can''t create an Association'
);

reset role;

select results_eq(
  $$ select association_id, is_admin from association_member where user_id = '00000000-0000-0000-0000-00000000000c' $$,
  $$ select id, true from association where name = 'Association C' $$,
  'the newcomer is still only a Member of their own Association'
);
select is(
  (select count(*)::integer from association_member where association_id = 901),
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
  perform public.create_association('Association F');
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
