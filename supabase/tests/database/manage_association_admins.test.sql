-- Inviting, listing and removing Association Admins (#100).
--
-- Association A has two Association Admins: "admin", who is a Member of
-- nothing, and "second", who is also a Member on the Default team and on a
-- League's team. It also has an Organization Admin and an ordinary Member.
-- Association B has one Association Admin. "invitee" has an account and
-- belongs to nothing.

begin;
create extension if not exists pgtap with schema extensions;

select plan(59);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000010001', 'admin@admins.test'),
  ('00000000-0000-0000-0000-000000010002', 'second@admins.test'),
  ('00000000-0000-0000-0000-000000010003', 'organization-admin@admins.test'),
  ('00000000-0000-0000-0000-000000010004', 'Member@Admins.Test'),
  ('00000000-0000-0000-0000-000000010005', 'admin-b@admins.test'),
  ('00000000-0000-0000-0000-000000010006', 'invitee@admins.test');

insert into association (id, name, sport) overriding system value values
  (1001, 'Association A', 'biathlon'),
  (1002, 'Association B', 'biathlon');

-- Swapped for ones with known ids.
delete from organization where association_id in (1001, 1002);
insert into organization (id, association_id, name) overriding system value values
  (10011, 1001, 'Fictional High'),
  (10021, 1002, 'Pretend Academy');

insert into association_admin (association_id, user_id) values
  (1001, '00000000-0000-0000-0000-000000010001'),
  (1001, '00000000-0000-0000-0000-000000010002'),
  (1002, '00000000-0000-0000-0000-000000010005');

insert into organization_member (organization_id, user_id, is_admin) values
  (10011, '00000000-0000-0000-0000-000000010002', false),
  (10011, '00000000-0000-0000-0000-000000010003', true),
  (10011, '00000000-0000-0000-0000-000000010004', false);

insert into league (id, association_id, name, league_date, season) overriding system value values
  (10901, 1001, 'League A', '2026-10-01', 2026);
insert into default_team_member (organization_id, user_id, role) values
  (10011, '00000000-0000-0000-0000-000000010002', 'placer');
insert into league_team_member (league_id, user_id, role) values
  (10901, '00000000-0000-0000-0000-000000010002', 'caller');

---------------------------------------------------------------------------
-- The server sends on behalf of the signed-in user, who must be an
-- Association Admin of that Association.
---------------------------------------------------------------------------

set local role service_role;

select throws_ok(
  $$ select public.send_invitation(null, 'x@admins.test', null, null, 'hash-x', '00000000-0000-0000-0000-000000010003', 1001) $$,
  '42501', 'Only an Association Admin can invite Association Admins',
  'an Organization Admin can''t invite an Association Admin'
);
select throws_ok(
  $$ select public.send_invitation(null, 'x@admins.test', null, null, 'hash-x', '00000000-0000-0000-0000-000000010004', 1001) $$,
  '42501', 'Only an Association Admin can invite Association Admins',
  'nor can a Member'
);
select throws_ok(
  $$ select public.send_invitation(null, 'x@admins.test', null, null, 'hash-x', '00000000-0000-0000-0000-000000010005', 1001) $$,
  '42501', 'Only an Association Admin can invite Association Admins',
  'nor another Association''s Association Admin'
);
select throws_ok(
  $$ select public.send_invitation(null, 'x@admins.test', null, null, 'hash-x', null, 1001) $$,
  '42501', 'Only an Association Admin can invite Association Admins',
  'the Invitation needs an inviter'
);
select throws_ok(
  $$ select public.send_invitation(10011, 'x@admins.test', null, null, 'hash-x', '00000000-0000-0000-0000-000000010001', 1001) $$,
  '22023', 'An invitation is to one organization or one association',
  'an Invitation can''t be to an Organization and the Association at once'
);
select throws_ok(
  $$ select public.send_invitation(null, 'x@admins.test', null, null, 'hash-x', '00000000-0000-0000-0000-000000010001') $$,
  '22023', 'An invitation is to one organization or one association',
  'nor to neither'
);
select throws_ok(
  $$ select public.send_invitation(null, 'x@admins.test', 'caller', null, 'hash-x', '00000000-0000-0000-0000-000000010001', 1001) $$,
  '22023', 'An Association Admin is invited without a team role',
  'nor name a team Role along with Association Admin'
);
select throws_ok(
  $$ select public.send_invitation(null, 'SECOND@admins.test', null, null, 'hash-x', '00000000-0000-0000-0000-000000010001', 1001) $$,
  '23505', 'second@admins.test is already an Association Admin',
  'someone who is already an Association Admin can''t be invited as one'
);

select lives_ok(
  $$ select public.send_invitation(null, ' Invitee@Admins.Test ', null, null, 'hash-1', '00000000-0000-0000-0000-000000010001', 1001) $$,
  'an Association Admin invites one by email'
);
select ok(
  (select expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour'
     from invitation where secret_hash = 'hash-1'),
  'the Invitation lasts 7 days'
);
select lives_ok(
  $$ select public.send_invitation(null, 'invitee@admins.test', null, null, 'hash-2', '00000000-0000-0000-0000-000000010002', 1001) $$,
  'the other one sends it again'
);
select results_eq(
  $$ select organization_id, association_id, email, secret_hash, invited_by_email from invitation where association_id = 1001 $$,
  $$ values (null::integer, 1001, 'invitee@admins.test', 'hash-2', 'second@admins.test') $$,
  'which replaces the open Invitation'
);
select lives_ok(
  $$ select public.send_invitation(null, 'member@admins.test', null, null, 'hash-member', '00000000-0000-0000-0000-000000010001', 1001) $$,
  'a Member can be invited as Association Admin'
);
select lives_ok(
  $$ select public.send_invitation(null, 'organization-admin@admins.test', null, null, 'hash-cancel', '00000000-0000-0000-0000-000000010001', 1001) $$,
  'and so can an Organization Admin'
);
select lives_ok(
  $$ select public.send_invitation(10011, 'invitee@admins.test', 'placer', null, 'hash-organization', '00000000-0000-0000-0000-000000010003') $$,
  'an Organization invites the same email'
);
select results_eq(
  $$ select association_id, organization_id, secret_hash from invitation where email = 'invitee@admins.test' order by 1 $$,
  $$ values (1001, null::integer, 'hash-2'), (null, 10011, 'hash-organization') $$,
  'and both Invitations stay open'
);

-- As the table owner, so only the constraints can stop it.
reset role;
select throws_ok(
  $$ insert into invitation (association_id, email, secret_hash, invited_by, invited_by_email)
       values (1001, 'invitee@admins.test', 'hash-dup', '00000000-0000-0000-0000-000000010001', 'admin@admins.test') $$,
  '23505', null, 'an email has at most one open Invitation per Association'
);
select throws_ok(
  $$ insert into invitation (association_id, organization_id, email, secret_hash, invited_by, invited_by_email)
       values (1001, 10011, 'x@admins.test', 'hash-both', '00000000-0000-0000-0000-000000010001', 'admin@admins.test') $$,
  '23514', null, 'and an Invitation is never to both'
);

---------------------------------------------------------------------------
-- Who is refused in the browser.
---------------------------------------------------------------------------

-- The test's own copy of the id, since the others can't read it.
create temporary table admin_invitation as
  select id from invitation where secret_hash = 'hash-cancel';
grant select on admin_invitation to anon, authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000010003", "role": "authenticated", "email": "organization-admin@admins.test"}';
select is_empty(
  $$ select * from public.association_admins(1001) $$,
  'an Organization Admin can''t see the list'
);
select results_eq(
  $$ select email from invitation $$,
  $$ values ('invitee@admins.test') $$,
  'and reads only the Invitation to the Organization'
);
select throws_ok(
  $$ select public.cancel_invitation((select id from admin_invitation)) $$,
  'P0002', 'No such pending invitation',
  'nor cancels one to the Association'
);
select throws_ok(
  $$ select public.remove_association_admin(1001, '00000000-0000-0000-0000-000000010002') $$,
  '42501', 'Only an Association Admin can remove Association Admins',
  'nor removes an Association Admin'
);
select throws_ok(
  $$ select public.send_invitation(null, 'x@admins.test', null, null, 'hash-x', '00000000-0000-0000-0000-000000010001', 1001) $$,
  '42501', null, 'nor sends an Invitation from the browser'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000010004", "role": "authenticated", "email": "member@admins.test"}';
select is_empty(
  $$ select * from public.association_admins(1001) $$,
  'a Member can''t see the list'
);
select is_empty($$ select 1 from invitation $$, 'nor any Invitation');
select throws_ok(
  $$ select public.cancel_invitation((select id from admin_invitation)) $$,
  'P0002', 'No such pending invitation', 'nor cancels one'
);
select throws_ok(
  $$ select public.remove_association_admin(1001, '00000000-0000-0000-0000-000000010002') $$,
  '42501', 'Only an Association Admin can remove Association Admins',
  'nor removes an Association Admin'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000010005", "role": "authenticated", "email": "admin-b@admins.test"}';
select is_empty(
  $$ select * from public.association_admins(1001) $$,
  'an Association Admin of another Association can''t see the list'
);
select is_empty($$ select 1 from invitation $$, 'nor any Invitation');
select throws_ok(
  $$ select public.cancel_invitation((select id from admin_invitation)) $$,
  'P0002', 'No such pending invitation', 'nor cancels one'
);
select throws_ok(
  $$ select public.remove_association_admin(1001, '00000000-0000-0000-0000-000000010002') $$,
  '42501', 'Only an Association Admin can remove Association Admins',
  'nor removes an Association Admin'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select * from public.association_admins(1001) $$,
  '42501', null, 'signed out, nobody sees the list'
);
select throws_ok(
  $$ select public.remove_association_admin(1001, '00000000-0000-0000-0000-000000010002') $$,
  '42501', null, 'nor removes an Association Admin'
);

---------------------------------------------------------------------------
-- An Association Admin sees the list and the Invitations, and cancels one.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000010001", "role": "authenticated", "email": "admin@admins.test"}';
select results_eq(
  $$ select user_id, email from public.association_admins(1001) $$,
  $$ values
       ('00000000-0000-0000-0000-000000010001'::uuid, 'admin@admins.test'),
       ('00000000-0000-0000-0000-000000010002'::uuid, 'second@admins.test') $$,
  'an Association Admin sees the list by email'
);
select results_eq(
  $$ select email from invitation where association_id = 1001 order by 1 $$,
  $$ values ('invitee@admins.test'), ('member@admins.test'), ('organization-admin@admins.test') $$,
  'and the open Invitations to the Association'
);
select lives_ok(
  $$ select public.cancel_invitation((select id from admin_invitation)) $$,
  'and cancels one'
);

---------------------------------------------------------------------------
-- Accepting.
---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000010006", "role": "authenticated", "email": "invitee@admins.test"}';
select results_eq(
  $$ select organization_name from public.my_pending_invitations() order by 1 $$,
  $$ values ('Association A'), ('Fictional High') $$,
  'an invitee sees that the Association has a pending Invitation for them'
);

reset role;
set local role service_role;
select throws_ok(
  $$ select public.accept_invitation('hash-cancel', '00000000-0000-0000-0000-000000010003') $$,
  'P0002', 'This invitation can no longer be used',
  'a cancelled Invitation can''t be accepted'
);
select throws_ok(
  $$ select public.accept_invitation('hash-2', '00000000-0000-0000-0000-000000010004') $$,
  '42501', 'This invitation is for a different email',
  'nor can one for a different email'
);
select results_eq(
  $$ select landing_association_id, landing_role::text, landing_league_id from public.accept_invitation('hash-2', '00000000-0000-0000-0000-000000010006') $$,
  $$ values (1001, null::text, null::integer) $$,
  'the invitee accepts and lands on the Association'
);

reset role;
select isnt_empty(
  $$ select 1 from association_admin where association_id = 1001 and user_id = '00000000-0000-0000-0000-000000010006' $$,
  'they are an Association Admin'
);
select is_empty(
  $$ select 1 from organization_member where user_id = '00000000-0000-0000-0000-000000010006' $$,
  'and a Member of no Organization'
);
set local role service_role;
select lives_ok(
  $$ select public.accept_invitation('hash-member', '00000000-0000-0000-0000-000000010004') $$,
  'a Member accepts'
);
reset role;
select results_eq(
  $$ select organization_id, is_admin from organization_member where user_id = '00000000-0000-0000-0000-000000010004' $$,
  $$ values (10011, false) $$,
  'and stays the Member they were'
);

---------------------------------------------------------------------------
-- Removing the Role.
---------------------------------------------------------------------------

-- "second" could otherwise come back through a link they sent themselves.
set local role service_role;
select lives_ok(
  $$ select public.send_invitation(null, 'second-again@admins.test', null, null, 'hash-back', '00000000-0000-0000-0000-000000010002', 1001) $$,
  'the one about to be removed invites another email'
);
select lives_ok(
  $$ select public.send_invitation(null, 'kept@admins.test', null, null, 'hash-kept', '00000000-0000-0000-0000-000000010001', 1001) $$,
  'and so does the other'
);
select lives_ok(
  $$ select public.send_invitation(10011, 'club@admins.test', null, null, 'hash-club', '00000000-0000-0000-0000-000000010002') $$,
  'the one about to be removed also invites to an Organization'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000010001", "role": "authenticated", "email": "admin@admins.test"}';
select throws_ok(
  $$ select public.remove_association_admin(1001, '00000000-0000-0000-0000-000000010003') $$,
  'P0002', 'No such Association Admin',
  'someone without the Role can''t be removed from it'
);
select lives_ok(
  $$ select public.remove_association_admin(1001, '00000000-0000-0000-0000-000000010002') $$,
  'an Association Admin removes another'
);
select results_eq(
  $$ select email from public.association_admins(1001) $$,
  $$ values ('admin@admins.test'), ('invitee@admins.test'), ('Member@Admins.Test') $$,
  'who is gone from the list'
);

reset role;
select results_eq(
  $$ select secret_hash from invitation
      where accepted_at is null and cancelled_at is null and secret_hash in ('hash-back', 'hash-kept', 'hash-club')
      order by 1 $$,
  $$ values ('hash-club'), ('hash-kept') $$,
  'the open Invitations they sent to be Association Admin are cancelled, and no others'
);
select results_eq(
  $$ select organization_id, is_admin from organization_member where user_id = '00000000-0000-0000-0000-000000010002' $$,
  $$ values (10011, false) $$,
  'they stay a Member'
);
select results_eq(
  $$ select role::text from default_team_member where user_id = '00000000-0000-0000-0000-000000010002' $$,
  $$ values ('placer') $$,
  'on the Default team'
);
select results_eq(
  $$ select league_id, role::text from league_team_member
      where user_id = '00000000-0000-0000-0000-000000010002' and ended_at is null $$,
  $$ values (10901, 'caller') $$,
  'and on the League''s team'
);

set local role authenticated;
select lives_ok(
  $$ select public.remove_association_admin(1001, '00000000-0000-0000-0000-000000010001') $$,
  'an Association Admin removes themselves'
);
select is_empty(
  $$ select * from public.association_admins(1001) $$,
  'and no longer sees the list'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000010005", "role": "authenticated", "email": "admin-b@admins.test"}';
select throws_ok(
  $$ select public.remove_association_admin(1002, '00000000-0000-0000-0000-000000010005') $$,
  '23514', 'An association must keep at least one Association Admin',
  'the last Association Admin can''t be removed'
);

---------------------------------------------------------------------------
-- The audit log.
---------------------------------------------------------------------------

reset role;
select results_eq(
  $$ select action, actor, coalesce(after, before) ->> 'email', coalesce(after, before) ->> 'role'
       from audit_log
      where association_id = 1001 and organization_id is null
      order by 1, 3 $$,
  $$ values
       ('association_admin.removed', 'admin@admins.test', 'admin@admins.test', null),
       ('association_admin.removed', 'admin@admins.test', 'second@admins.test', null),
       ('invitation.accepted', 'invitee@admins.test', 'invitee@admins.test', 'association_admin'),
       ('invitation.accepted', 'member@admins.test', 'member@admins.test', 'association_admin'),
       ('invitation.cancelled', 'admin@admins.test', 'kept@admins.test', 'association_admin'),
       ('invitation.cancelled', 'admin@admins.test', 'organization-admin@admins.test', 'association_admin'),
       ('invitation.cancelled', 'admin@admins.test', 'second-again@admins.test', 'association_admin'),
       ('invitation.replaced', 'second@admins.test', 'invitee@admins.test', 'association_admin'),
       ('invitation.sent', 'admin@admins.test', 'invitee@admins.test', 'association_admin'),
       ('invitation.sent', 'admin@admins.test', 'kept@admins.test', 'association_admin'),
       ('invitation.sent', 'admin@admins.test', 'member@admins.test', 'association_admin'),
       ('invitation.sent', 'admin@admins.test', 'organization-admin@admins.test', 'association_admin'),
       ('invitation.sent', 'second@admins.test', 'second-again@admins.test', 'association_admin') $$,
  'each invite, replacement, cancel, accept and removal is in the audit log'
);
select is_empty(
  $$ select 1 from audit_log where after::text like '%hash-%' or before::text like '%hash-%' $$,
  'which never holds the secret'
);

select * from finish();
rollback;
