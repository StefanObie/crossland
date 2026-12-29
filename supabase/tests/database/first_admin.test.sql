-- Adding an Organization by inviting its first Admin (#105).
--
-- Association A has two Association Admins, neither a Member of its first
-- Organization, which has its own Organization Admin and a plain Member.
-- Association B has an Association Admin. "invitee", "other" and "outsider"
-- have accounts but are in no Association.
--
-- invite_first_admin is called by the server, on behalf of the user in its last
-- parameter but one. With check_only it says whether the rest would go through.

begin;
create extension if not exists pgtap with schema extensions;

select plan(65);

-- Fixtures, written as the table owner so RLS doesn't apply.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f000a', 'Boss@First.Test'),
  ('00000000-0000-0000-0000-0000000f00aa', 'boss-two@first.test'),
  ('00000000-0000-0000-0000-0000000f000b', 'boss-b@first.test'),
  ('00000000-0000-0000-0000-0000000f00a1', 'org-admin@first.test'),
  ('00000000-0000-0000-0000-0000000f00a2', 'member@first.test'),
  ('00000000-0000-0000-0000-0000000f00c1', 'invitee@first.test'),
  ('00000000-0000-0000-0000-0000000f00c2', 'other@first.test'),
  ('00000000-0000-0000-0000-0000000f00c3', 'outsider@first.test');

insert into association (id, name, sport) overriding system value values
  (951, 'Fictional North', 'biathlon'),
  (952, 'Pretend South', 'biathlon');

-- Swapped for ones with known ids.
delete from organization where association_id in (951, 952);
insert into organization (id, association_id, name) overriding system value values
  (9511, 951, 'Fictional High'),
  (9521, 952, 'Pretend Academy');

insert into association_admin (association_id, user_id) values
  (951, '00000000-0000-0000-0000-0000000f000a'),
  (951, '00000000-0000-0000-0000-0000000f00aa'),
  (952, '00000000-0000-0000-0000-0000000f000b');
insert into organization_member (organization_id, user_id, is_admin) values
  (9511, '00000000-0000-0000-0000-0000000f00a1', true),
  (9511, '00000000-0000-0000-0000-0000000f00a2', false),
  (9521, '00000000-0000-0000-0000-0000000f000b', true);

-- What each Organization of Association A has: its Admins, and its open
-- Invitations with their secrets.
create temporary view organization_now as
  select
    o.name,
    (select string_agg(lower(u.email), ', ' order by u.email)
       from organization_member m join auth.users u on u.id = m.user_id
      where m.organization_id = o.id and m.is_admin) as admins,
    (select string_agg(i.email || ' ' || i.secret_hash, ', ' order by i.email)
       from invitation i
      where i.organization_id = o.id and i.accepted_at is null and i.cancelled_at is null) as open_invitations
  from organization o
  where o.association_id = 951;

-- The server can't read this table itself.
create function pg_temp.organization_called(called text) returns integer
language sql security definer set search_path = '' as
  $$ select id from public.organization where association_id = 951 and name = called $$;

---------------------------------------------------------------------------
-- Who is refused.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000f000a", "role": "authenticated", "email": "boss@first.test"}';
select throws_ok(
  $$ select public.invite_first_admin(951, null, 'Sneaky Club', 'invitee@first.test', 'hash-mine', '00000000-0000-0000-0000-0000000f000a') $$,
  '42501', null,
  'the browser cannot call it, not even an Association Admin''s, or it could choose the secret'
);
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select public.invite_first_admin(951, null, 'Sneaky Club', 'invitee@first.test', 'hash-mine', '00000000-0000-0000-0000-0000000f000a') $$,
  '42501', null,
  'nor can anyone signed out'
);

set local role service_role;
select throws_ok(
  format(
    $$ select public.invite_first_admin(951, null, 'Sneaky Club', 'invitee@first.test', 'hash-x', %L, %L) $$,
    who.id, only_checking
  ),
  '42501', 'Only an Association Admin can add an organization',
  format('%s cannot add one%s', who.label, case when only_checking then ', nor check a name' else '' end)
)
from (values
  ('00000000-0000-0000-0000-0000000f00a1'::uuid, 'an Organization Admin'),
  ('00000000-0000-0000-0000-0000000f00a2', 'a Member'),
  ('00000000-0000-0000-0000-0000000f000b', 'an Association Admin of another Association'),
  ('00000000-0000-0000-0000-0000000f00c3', 'someone in no Association'),
  (null, 'nobody')
) as who (id, label), (values (true), (false)) as c (only_checking);

---------------------------------------------------------------------------
-- What is refused.
---------------------------------------------------------------------------

select throws_ok(
  $$ select public.invite_first_admin(951, null, ' FICTIONAL high ', 'invitee@first.test', 'hash-x', '00000000-0000-0000-0000-0000000f000a', true) $$,
  '23505', 'This association already has an organization called Fictional High',
  'a name used in the Association is refused, also with other capitals'
);
select throws_ok(
  $$ select public.invite_first_admin(951, null, '  ', 'invitee@first.test', 'hash-x', '00000000-0000-0000-0000-0000000f000a') $$,
  '22023', 'An organization needs a name', 'it needs a name'
);
select throws_ok(
  $$ select public.invite_first_admin(951, null, 'Imaginary Club', 'invitee', 'hash-x', '00000000-0000-0000-0000-0000000f000a') $$,
  '22023', 'An invitation needs an email address', 'it needs an email'
);
select throws_ok(
  $$ select public.invite_first_admin(951, null, 'Imaginary Club', 'invitee@first.test', ' ', '00000000-0000-0000-0000-0000000f000a') $$,
  '22023', 'An invitation needs a secret', 'it needs a secret'
);
select throws_ok(
  $$ select public.invite_first_admin(951, 9511, 'Imaginary Club', 'invitee@first.test', 'hash-x', '00000000-0000-0000-0000-0000000f000a') $$,
  '22023', 'Name a new organization or choose one, not both', 'it is about one Organization'
);
select results_eq(
  $$ select public.invite_first_admin(951, null, 'Imaginary Club', 'invitee@first.test', 'hash-x', '00000000-0000-0000-0000-0000000f000a', true) $$,
  $$ values (true) $$,
  'checking says that an Invitation would be sent'
);

reset role;
select results_eq(
  $$ select name, admins, open_invitations from organization_now $$,
  $$ values ('Fictional High', 'org-admin@first.test', null::text) $$,
  'none of that created anything'
);
select is_empty(
  $$ select 1 from audit_log where association_id in (951, 952) $$,
  'or was written to the audit log'
);
select throws_ok(
  $$ insert into organization (association_id, name) values (951, 'fictional HIGH') $$,
  '23505', null,
  'the table itself refuses the name too'
);

---------------------------------------------------------------------------
-- Adding one.
---------------------------------------------------------------------------

set local role service_role;
select results_eq(
  $$ select public.invite_first_admin(951, null, ' Imaginary Club ', ' Invitee@First.Test ', 'hash-1', '00000000-0000-0000-0000-0000000f000a') $$,
  $$ values (true) $$,
  'an Association Admin adds an Organization'
);
select lives_ok(
  $$ select public.invite_first_admin(952, null, 'Fictional High', 'invitee@first.test', 'hash-b', '00000000-0000-0000-0000-0000000f000b') $$,
  'another Association may use a name that this one has'
);
reset role;
select results_eq(
  $$ select name, admins, open_invitations from organization_now order by name $$,
  $$ values
       ('Fictional High', 'org-admin@first.test', null::text),
       ('Imaginary Club', null, 'invitee@first.test hash-1') $$,
  'it is there at once, with one open Invitation and no Admin'
);
select results_eq(
  $$ select l.action, l.actor, o.name, l.after from audit_log l join organization o on o.id = l.organization_id
     where l.association_id = 951 order by l.action $$,
  $$ values
       ('invitation.sent', 'Boss@First.Test', 'Imaginary Club', '{"email": "invitee@first.test", "role": "organization_admin"}'::jsonb),
       ('organization.added', 'Boss@First.Test', 'Imaginary Club', '{"name": "Imaginary Club"}'::jsonb) $$,
  'both are in the audit log'
);

create temporary table secret as select id, secret_hash from invitation;
grant select on secret to authenticated;

select throws_ok(
  $$ insert into invitation (organization_id, email, as_first_admin, secret_hash, invited_by, invited_by_email)
     values (pg_temp.organization_called('Imaginary Club'), 'second@first.test', true, 'hash-second', '00000000-0000-0000-0000-0000000f000a', 'boss@first.test') $$,
  '23505', null,
  'an Organization has at most one open Invitation for its first Admin'
);

-- In the browser.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000f000a", "role": "authenticated", "email": "boss@first.test"}';
select results_eq(
  $$ select email, as_first_admin from invitation $$,
  $$ values ('invitee@first.test', true) $$,
  'the Association Admin reads the Invitation'
);
select lives_ok(
  $$ insert into league (name, league_date, season, association_id, organization_id)
     values ('Club League', '2027-03-06', 2027, 951, pg_temp.organization_called('Imaginary Club')) $$,
  'and can already create a League there'
);
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000f00a1", "role": "authenticated", "email": "org-admin@first.test"}';
select results_eq(
  $$ select name from organization order by name $$,
  $$ values ('Fictional High'), ('Imaginary Club') $$,
  'an Organization Admin of another Organization sees its name'
);
select is_empty($$ select 1 from invitation $$, 'but not who is invited');
select throws_ok(
  $$ select public.cancel_invitation((select id from secret where secret_hash = 'hash-1')) $$,
  'P0002', 'No such pending invitation',
  'and cannot cancel it'
);

---------------------------------------------------------------------------
-- Sending again.
---------------------------------------------------------------------------

set local role service_role;
select throws_ok(
  format(
    $$ select public.invite_first_admin(951, pg_temp.organization_called('Imaginary Club'), null, 'other@first.test', 'hash-x', %L) $$, who.id
  ),
  '42501', 'Only an Association Admin can add an organization',
  format('%s cannot send it again', who.label)
)
from (values
  ('00000000-0000-0000-0000-0000000f00a1'::uuid, 'an Organization Admin of another Organization'),
  ('00000000-0000-0000-0000-0000000f00a2', 'a Member'),
  ('00000000-0000-0000-0000-0000000f000b', 'an Association Admin of another Association')
) as who (id, label);
select throws_ok(
  $$ select public.invite_first_admin(952, pg_temp.organization_called('Imaginary Club'), null, 'other@first.test', 'hash-x', '00000000-0000-0000-0000-0000000f000b') $$,
  'P0002', 'No such organization',
  'nor by naming the Association they are an Association Admin of'
);
select throws_ok(
  $$ select public.invite_first_admin(951, 9511, null, 'other@first.test', 'hash-x', '00000000-0000-0000-0000-0000000f000a') $$,
  '23505', 'Fictional High already has an Admin',
  'an Organization with an Admin has no first one to invite'
);

select lives_ok(
  $$ select public.invite_first_admin(951, pg_temp.organization_called('Imaginary Club'), null, 'other@first.test', 'hash-x', '00000000-0000-0000-0000-0000000f00aa', true) $$,
  'checking whether it can be sent again'
);
select is(
  (select count(*)::int from invitation where secret_hash = 'hash-1' and cancelled_at is null), 1,
  'leaves the first one open'
);
select results_eq(
  $$ select public.invite_first_admin(951, pg_temp.organization_called('Imaginary Club'), null, 'other@first.test', 'hash-2', '00000000-0000-0000-0000-0000000f00aa') $$,
  $$ values (true) $$,
  'another Association Admin sends it again to another email'
);
reset role;
select results_eq(
  $$ select open_invitations from organization_now where name = 'Imaginary Club' $$,
  $$ values ('other@first.test hash-2') $$,
  'which replaces the first one'
);
select throws_ok(
  $$ select public.accept_invitation('hash-1', '00000000-0000-0000-0000-0000000f00c1') $$,
  'P0002', 'This invitation can no longer be used',
  'so the first link stops working'
);

-- An expired one, sent to the same email again.
update invitation set expires_at = now() - interval '1 minute' where secret_hash = 'hash-2';
select throws_ok(
  $$ select public.accept_invitation('hash-2', '00000000-0000-0000-0000-0000000f00c2') $$,
  'P0002', 'This invitation can no longer be used',
  'an expired one can''t be accepted'
);
set local role service_role;
select lives_ok(
  $$ select public.invite_first_admin(951, pg_temp.organization_called('Imaginary Club'), null, 'other@first.test', 'hash-3', '00000000-0000-0000-0000-0000000f000a') $$,
  'and can be sent again to the same email'
);

---------------------------------------------------------------------------
-- Accepting.
---------------------------------------------------------------------------

select throws_ok(
  $$ select public.accept_invitation('hash-3', '00000000-0000-0000-0000-0000000f00c1') $$,
  '42501', 'This invitation is for a different email',
  'only the invited email can accept it'
);
select results_eq(
  $$ select landing_association_id, landing_role::text, landing_league_id from public.accept_invitation('hash-3', '00000000-0000-0000-0000-0000000f00c2') $$,
  $$ values (951, null::text, null::integer) $$,
  'the invitee accepts it'
);
reset role;
select results_eq(
  $$ select o.name, m.is_admin from organization_member m join organization o on o.id = m.organization_id
     where m.user_id = '00000000-0000-0000-0000-0000000f00c2' $$,
  $$ values ('Imaginary Club', true) $$,
  'and is a Member and Organization Admin of that Organization only'
);
select is_empty(
  $$ select 1 from association_admin where user_id = '00000000-0000-0000-0000-0000000f00c2' $$,
  'and no Association Admin'
);
select bag_eq(
  $$ select l.action, l.actor, coalesce(l.before, l.after) ->> 'email' from audit_log l
     where l.organization_id = pg_temp.organization_called('Imaginary Club') and l.entity = 'invitation' $$,
  $$ values
       ('invitation.sent', 'Boss@First.Test', 'invitee@first.test'),
       ('invitation.cancelled', 'boss-two@first.test', 'invitee@first.test'),
       ('invitation.sent', 'boss-two@first.test', 'other@first.test'),
       ('invitation.cancelled', 'Boss@First.Test', 'other@first.test'),
       ('invitation.sent', 'Boss@First.Test', 'other@first.test'),
       ('invitation.accepted', 'other@first.test', 'other@first.test') $$,
  'adding, sending again and accepting are in the audit log'
);

---------------------------------------------------------------------------
-- With their own email, the Association Admin is its Admin at once.
---------------------------------------------------------------------------

set local role service_role;
select results_eq(
  $$ select public.invite_first_admin(951, null, 'Own Club', 'boss@first.test', 'hash-own', '00000000-0000-0000-0000-0000000f000a', checking)
     from (values (true), (false)) as c (checking) $$,
  $$ values (false), (false) $$,
  'no Invitation is sent to their own email'
);
select lives_ok(
  $$ select public.invite_first_admin(951, null, 'Late Club', 'invitee@first.test', 'hash-late', '00000000-0000-0000-0000-0000000f000a') $$,
  'one more, with someone else''s email'
);
select results_eq(
  $$ select public.invite_first_admin(951, pg_temp.organization_called('Late Club'), null, 'boss@first.test', 'hash-own', '00000000-0000-0000-0000-0000000f000a') $$,
  $$ values (false) $$,
  'which they then take on themselves'
);
reset role;
select results_eq(
  $$ select name, admins, open_invitations from organization_now where name in ('Own Club', 'Late Club') order by name $$,
  $$ values ('Late Club', 'boss@first.test', null::text), ('Own Club', 'boss@first.test', null) $$,
  'they are the Admin of both, with no open Invitation'
);
select results_eq(
  $$ select o.name, l.after ->> 'email' from audit_log l join organization o on o.id = l.organization_id
     where l.action = 'member.made-admin' and l.association_id = 951 order by 1 $$,
  $$ values ('Late Club', 'Boss@First.Test'), ('Own Club', 'Boss@First.Test') $$,
  'which is in the audit log'
);

---------------------------------------------------------------------------
-- An ordinary Invitation to the same Organization.
---------------------------------------------------------------------------

set local role service_role;
select lives_ok(
  $$ select public.invite_first_admin(951, null, 'Mixed Club', 'invitee@first.test', 'hash-first', '00000000-0000-0000-0000-0000000f000a') $$,
  'one more Organization is added'
);
select lives_ok(
  $$ select public.send_invitation(
       pg_temp.organization_called('Mixed Club'), 'invitee@first.test', 'caller', null, 'hash-plain', '00000000-0000-0000-0000-0000000f000a'
     ) $$,
  'the invitee is then invited as a Caller instead'
);
select lives_ok(
  $$ select public.accept_invitation('hash-plain', '00000000-0000-0000-0000-0000000f00c1') $$,
  'and accepts that'
);
reset role;
select results_eq(
  $$ select admins, open_invitations from organization_now where name = 'Mixed Club' $$,
  $$ values (null::text, null::text) $$,
  'an ordinary Invitation to the same email replaces it, and makes nobody an Admin'
);
set local role service_role;
select throws_ok(
  $$ select public.invite_first_admin(951, pg_temp.organization_called('Mixed Club'), null, 'invitee@first.test', 'hash-x', '00000000-0000-0000-0000-0000000f000a') $$,
  '23505', 'invitee@first.test is already a Member there, so make them an Admin on its Members tab',
  'someone who is already a Member isn''t invited'
);

-- Once a Member is made its Admin, the first-Admin Invitation is no longer open.
select lives_ok(
  $$ select public.invite_first_admin(951, pg_temp.organization_called('Mixed Club'), null, 'other@first.test', 'hash-wrong', '00000000-0000-0000-0000-0000000f000a') $$,
  'someone else can still be'
);
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000f000a", "role": "authenticated", "email": "boss@first.test"}';
select lives_ok(
  $$ select public.set_member_admin(pg_temp.organization_called('Mixed Club'), '00000000-0000-0000-0000-0000000f00c1', true) $$,
  'the Association Admin makes a Member the Admin instead'
);
reset role;
select results_eq(
  $$ select admins, open_invitations from organization_now where name = 'Mixed Club' $$,
  $$ values ('invitee@first.test', null::text) $$,
  'which cancels the Invitation for the first one'
);

---------------------------------------------------------------------------
-- An Association Admin who is removed can't come back as an Organization Admin.
---------------------------------------------------------------------------

set local role service_role;
select lives_ok(
  $$ select public.invite_first_admin(951, null, 'Left Club', 'outsider@first.test', 'hash-left', '00000000-0000-0000-0000-0000000f00aa') $$,
  'the second Association Admin adds an Organization'
);
set local role authenticated;
select lives_ok(
  $$ select public.remove_association_admin(951, '00000000-0000-0000-0000-0000000f00aa') $$,
  'and is removed'
);
reset role;
select results_eq(
  $$ select admins, open_invitations from organization_now where name = 'Left Club' $$,
  $$ values (null::text, null::text) $$,
  'the Invitation they sent for its first Admin is cancelled'
);
select results_eq(
  $$ select o.name, l.actor, l.before from audit_log l join organization o on o.id = l.organization_id
     where l.action = 'invitation.cancelled' and o.name in ('Left Club', 'Mixed Club') and l.before ->> 'email' in ('outsider@first.test', 'other@first.test') order by 1 $$,
  $$ values
       ('Left Club', 'boss@first.test', '{"email": "outsider@first.test", "role": "organization_admin"}'::jsonb),
       ('Mixed Club', 'boss@first.test', '{"email": "other@first.test", "role": "organization_admin"}'::jsonb) $$,
  'both are in the audit log'
);

select * from finish();
rollback;
