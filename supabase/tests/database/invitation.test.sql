-- Invitations (#34).
--
-- Association A has an Admin, an ordinary Member and a League. Association
-- B has its own Admin. "invitee" has an account but no Membership; "new
-- hire" is added to Association A by an accepted Invitation. Both have one
-- Organization, until the last block adds a second one to Association A.

begin;
create extension if not exists pgtap with schema extensions;

select plan(60);

-- Fixtures, written as the table owner so RLS doesn't apply.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000e000a', 'admin-a@invite.test'),
  ('00000000-0000-0000-0000-0000000e000b', 'admin-b@invite.test'),
  ('00000000-0000-0000-0000-0000000e00a1', 'member@invite.test'),
  ('00000000-0000-0000-0000-0000000e00c1', 'Invitee@Invite.Test'),
  ('00000000-0000-0000-0000-0000000e00c2', 'stranger@invite.test'),
  ('00000000-0000-0000-0000-0000000e00c3', 'gone@invite.test'),
  ('00000000-0000-0000-0000-0000000e00c4', 'late@invite.test');

insert into association (id, name, sport) overriding system value values
  (901, 'Association A', 'biathlon'),
  (902, 'Association B', 'biathlon');

-- Swapped for ones with known ids.
delete from organization where association_id in (901, 902);
insert into organization (id, association_id, name) overriding system value values
  (9011, 901, 'Fictional High'),
  (9021, 902, 'Pretend Academy');

insert into organization_member (organization_id, user_id, is_admin) values
  (9011, '00000000-0000-0000-0000-0000000e000a', true),
  (9011, '00000000-0000-0000-0000-0000000e00a1', false),
  (9021, '00000000-0000-0000-0000-0000000e000b', true);

insert into league (id, association_id, name, league_date, season) overriding system value values
  (9901, 901, 'League A', '2026-10-01', 2026),
  (9902, 902, 'League B', '2026-10-01', 2026);

---------------------------------------------------------------------------
-- The browser can't send Invitations at all: whoever calls send_invitation
-- picks the secret, so only the app's server may.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000e000b", "role": "authenticated", "email": "admin-b@invite.test"}';

-- The account takeover: an Admin of their own Association invites someone
-- else's email with a secret they chose, then follows their own link.
select throws_ok(
  $$ select public.send_invitation(9021, 'admin-a@invite.test', null, null, 'hash-attacker', '00000000-0000-0000-0000-0000000e000b') $$,
  '42501', null,
  'an Admin cannot send an Invitation from the browser, even for their own Association'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000e00a1", "role": "authenticated", "email": "member@invite.test"}';

select throws_ok(
  $$ insert into invitation (organization_id, email, secret_hash, invited_by, invited_by_email)
       values (9011, 'x@invite.test', 'hash-direct', '00000000-0000-0000-0000-0000000e00a1', 'member@invite.test') $$,
  '42501', null,
  'nobody can insert an Invitation directly'
);

---------------------------------------------------------------------------
-- The server sends on behalf of the signed-in user, who must be an Admin.
---------------------------------------------------------------------------

reset role;
set local role service_role;

select throws_ok(
  $$ select public.send_invitation(9011, 'x@invite.test', null, null, 'hash-member', '00000000-0000-0000-0000-0000000e00a1') $$,
  '42501', 'Only an Admin can invite Members',
  'an ordinary Member cannot send an Invitation'
);
select throws_ok(
  $$ select public.send_invitation(9011, 'x@invite.test', null, null, 'hash-other-association', '00000000-0000-0000-0000-0000000e000b') $$,
  '42501', 'Only an Admin can invite Members',
  'another Association''s Admin cannot send an Invitation for it'
);
select throws_ok(
  $$ select public.send_invitation(9011, 'x@invite.test', null, null, 'hash-nobody', null) $$,
  '42501', 'Only an Admin can invite Members',
  'an Invitation needs an inviter'
);

---------------------------------------------------------------------------
-- An Admin sends, replaces and cancels Invitations. Sending runs as the
-- server (service_role) on Admin A's behalf; reading, writing directly and
-- cancelling run in Admin A's browser (authenticated).
---------------------------------------------------------------------------

select lives_ok(
  $$ select public.send_invitation(9011, '  Invitee@Invite.Test ', 'caller', 9901, 'hash-1', '00000000-0000-0000-0000-0000000e000a') $$,
  'an Admin invites someone with a Role on a League'
);
select results_eq(
  $$ select email, role::text, league_id, invited_by_email from invitation where organization_id = 9011 $$,
  $$ values ('invitee@invite.test', 'caller', 9901, 'admin-a@invite.test') $$,
  'the email is normalized and the sender recorded'
);
select ok(
  (select expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour'
     from invitation where organization_id = 9011),
  'an Invitation lasts 7 days'
);

-- In Admin A's browser:
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000e000a", "role": "authenticated", "email": "admin-a@invite.test"}';
select throws_ok(
  $$ select secret_hash from invitation $$,
  '42501', null,
  'the secret hash cannot be read, even by an Admin'
);

-- As the server:
set local role service_role;

select lives_ok(
  $$ select public.send_invitation(9011, 'invitee@invite.test', 'official', null, 'hash-2', '00000000-0000-0000-0000-0000000e000a') $$,
  'sending again to the same email replaces the open Invitation'
);
select results_eq(
  $$ select count(*)::int, min(role::text), min(league_id) from invitation where organization_id = 9011 $$,
  $$ values (1, 'official', null::integer) $$,
  'there is still one open Invitation, now with the new Role'
);

select throws_ok(
  $$ select public.send_invitation(9011, 'member@invite.test', null, null, 'hash-3', '00000000-0000-0000-0000-0000000e000a') $$,
  '23505', 'member@invite.test is already a Member',
  'inviting an existing Member is refused'
);
select throws_ok(
  $$ select public.send_invitation(9011, 'y@invite.test', 'placer', 9902, 'hash-4', '00000000-0000-0000-0000-0000000e000a') $$,
  '22023', 'That league does not exist',
  'a League from another Association cannot be named'
);
select throws_ok(
  $$ select public.send_invitation(9011, 'y@invite.test', 'placer', 999999, 'hash-5', '00000000-0000-0000-0000-0000000e000a') $$,
  '22023', 'That league does not exist',
  'the League must exist when sent'
);

-- In Admin A's browser:
set local role authenticated;
select throws_ok(
  $$ insert into invitation (organization_id, email, secret_hash, invited_by, invited_by_email)
       values (9011, 'invitee@invite.test', 'hash-dup', '00000000-0000-0000-0000-0000000e000a', 'admin-a@invite.test') $$,
  '42501', null,
  'an Admin cannot write Invitations directly either'
);

-- As the table owner, so only the unique index can stop it:
reset role;
select throws_ok(
  $$ insert into invitation (organization_id, email, secret_hash, invited_by, invited_by_email)
       values (9011, 'invitee@invite.test', 'hash-dup', '00000000-0000-0000-0000-0000000e000a', 'admin-a@invite.test') $$,
  '23505', null,
  'an email has at most one open Invitation per Organization'
);

-- As the server, on Admin B's behalf:
set local role service_role;
select lives_ok(
  $$ select public.send_invitation(9021, 'invitee@invite.test', null, null, 'hash-b', '00000000-0000-0000-0000-0000000e000b') $$,
  'the same email can be invited to a different Association'
);

---------------------------------------------------------------------------
-- Cancelling.
---------------------------------------------------------------------------

-- Still as the server, on Admin A's behalf:
select lives_ok(
  $$ select public.send_invitation(9011, 'cancel-me@invite.test', null, null, 'hash-cancel', '00000000-0000-0000-0000-0000000e000a') $$,
  'an Admin sends another Invitation'
);

-- In Admin A's browser:
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000e000a", "role": "authenticated", "email": "admin-a@invite.test"}';
select lives_ok(
  $$ select public.cancel_invitation((select id from invitation where email = 'cancel-me@invite.test')) $$,
  'an Admin cancels a pending Invitation'
);
select throws_ok(
  $$ select public.cancel_invitation((select id from invitation where email = 'cancel-me@invite.test')) $$,
  'P0002', 'No such pending invitation',
  'cancelling only applies to pending Invitations'
);

reset role;

select throws_ok(
  $$ select public.accept_invitation('hash-cancel', '00000000-0000-0000-0000-0000000e00c2') $$,
  'P0002', 'This invitation can no longer be used',
  'a cancelled Invitation cannot be accepted'
);

select results_eq(
  $$ select action from audit_log where association_id = 901 and entity = 'invitation' order by action $$,
  $$ values ('invitation.cancelled'), ('invitation.replaced'), ('invitation.sent'), ('invitation.sent') $$,
  'sending, replacing and cancelling are audited'
);
select is(
  (select count(*)::int from audit_log where after::text like '%hash-%' or before::text like '%hash-%'),
  0,
  'the audit log never holds the secret'
);

---------------------------------------------------------------------------
-- The invitee's own view.
---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000e00c1", "role": "authenticated", "email": "Invitee@Invite.Test"}';

select results_eq(
  $$ select organization_name from public.my_pending_invitations() order by 1 $$,
  $$ values ('Fictional High'), ('Pretend Academy') $$,
  'an invitee sees which Organizations have a pending Invitation for them'
);
select is_empty(
  $$ select 1 from invitation $$,
  'an invitee cannot read Invitations'
);
select throws_ok(
  $$ select public.accept_invitation('hash-2', '00000000-0000-0000-0000-0000000e00c1') $$,
  '42501', null,
  'the browser cannot accept an Invitation, even its own'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000e00c2", "role": "authenticated", "email": "stranger@invite.test"}';
select is_empty(
  $$ select 1 from public.my_pending_invitations() $$,
  'someone else has no pending Invitations'
);

---------------------------------------------------------------------------
-- Accepting.
---------------------------------------------------------------------------

reset role;
set local role service_role;

select throws_ok(
  $$ select public.accept_invitation('hash-2', '00000000-0000-0000-0000-0000000e00c2') $$,
  '42501', 'This invitation is for a different email',
  'an Invitation can only be accepted by the invited email'
);
select throws_ok(
  $$ select public.accept_invitation('not-a-real-hash', '00000000-0000-0000-0000-0000000e00c1') $$,
  'P0002', 'This invitation can no longer be used',
  'an unknown secret is refused'
);

select results_eq(
  $$ select landing_association_id, landing_role::text, landing_league_id from public.accept_invitation('hash-2', '00000000-0000-0000-0000-0000000e00c1') $$,
  $$ values (901, 'official', null::integer) $$,
  'accepting returns where the invitee lands'
);
reset role;
select results_eq(
  $$ select o.association_id, m.is_admin from organization_member m join organization o on o.id = m.organization_id where m.user_id = '00000000-0000-0000-0000-0000000e00c1' $$,
  $$ values (901, false) $$,
  'accepting makes the invitee a Member, not an Admin'
);
select results_eq(
  $$ select role::text from default_team_member where organization_id = 9011 and user_id = '00000000-0000-0000-0000-0000000e00c1' $$,
  $$ values ('official') $$,
  'a Default team Role is added'
);
set local role service_role;
select throws_ok(
  $$ select public.accept_invitation('hash-2', '00000000-0000-0000-0000-0000000e00c1') $$,
  'P0002', 'This invitation can no longer be used',
  'an Invitation works once'
);

-- An existing user keeps their other Associations.
select lives_ok(
  $$ select public.accept_invitation('hash-b', '00000000-0000-0000-0000-0000000e00c1') $$,
  'the same user accepts an Invitation from another Association'
);
reset role;
select results_eq(
  $$ select o.association_id from organization_member m join organization o on o.id = m.organization_id where m.user_id = '00000000-0000-0000-0000-0000000e00c1' order by 1 $$,
  $$ values (901), (902) $$,
  'they keep their other Associations'
);

-- A Role on a League's team, a League that has since gone, and expiry.
insert into invitation (organization_id, email, role, league_id, secret_hash, invited_by, invited_by_email, expires_at) values
  (9011, 'stranger@invite.test', 'caller', 9901, 'hash-league', '00000000-0000-0000-0000-0000000e000a', 'admin-a@invite.test', now() + interval '1 day'),
  (9011, 'gone@invite.test', 'placer', 999999, 'hash-gone', '00000000-0000-0000-0000-0000000e000a', 'admin-a@invite.test', now() + interval '1 day'),
  (9011, 'late@invite.test', null, null, 'hash-late', '00000000-0000-0000-0000-0000000e000a', 'admin-a@invite.test', now() - interval '1 minute');

set local role service_role;

select results_eq(
  $$ select landing_association_id, landing_role::text, landing_league_id from public.accept_invitation('hash-league', '00000000-0000-0000-0000-0000000e00c2') $$,
  $$ values (901, 'caller', 9901) $$,
  'a League Role lands on that League'
);
reset role;
select results_eq(
  $$ select league_id, role::text from league_team_member where user_id = '00000000-0000-0000-0000-0000000e00c2' and ended_at is null $$,
  $$ values (9901, 'caller') $$,
  'the League team entry is added'
);
set local role service_role;
select results_eq(
  $$ select landing_association_id, landing_role::text, landing_league_id from public.accept_invitation('hash-gone', '00000000-0000-0000-0000-0000000e00c3') $$,
  $$ values (901, 'placer', null::integer) $$,
  'a League that has since gone is skipped and the invitee lands on the Association'
);
reset role;
select is(
  (select count(*)::int from organization_member m join organization o on o.id = m.organization_id where m.user_id = '00000000-0000-0000-0000-0000000e00c3' and o.association_id = 901),
  1,
  'the invitee is still made a Member'
);
set local role service_role;
select throws_ok(
  $$ select public.accept_invitation('hash-late', '00000000-0000-0000-0000-0000000e00c4') $$,
  'P0002', 'This invitation can no longer be used',
  'an expired Invitation cannot be accepted'
);

reset role;
select is(
  (select count(*)::int from audit_log where association_id = 901 and action = 'invitation.accepted'),
  3,
  'accepting is audited'
);

---------------------------------------------------------------------------
-- A second Organization in Association A, with its own League. Admin A is
-- now Association Admin too, and "member" is a Member of the first.
---------------------------------------------------------------------------

insert into organization (id, association_id, name) overriding system value values
  (9012, 901, 'Imaginary Club');
insert into league (id, association_id, organization_id, name, league_date, season) overriding system value values
  (9903, 901, 9012, 'Club League', '2026-10-08', 2026);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000e00c5', 'both@invite.test');
insert into association_admin (association_id, user_id) values
  (901, '00000000-0000-0000-0000-0000000e000a');

set local role service_role;

select lives_ok(
  $$ select public.send_invitation(9011, 'both@invite.test', 'placer', null, 'hash-high-1', '00000000-0000-0000-0000-0000000e000a') $$,
  'one Organization invites an email'
);
select lives_ok(
  $$ select public.send_invitation(9012, 'both@invite.test', 'caller', null, 'hash-club-1', '00000000-0000-0000-0000-0000000e000a') $$,
  'another Organization in the Association invites the same email'
);
select lives_ok(
  $$ select public.send_invitation(9012, 'both@invite.test', 'timekeeper', 9903, 'hash-club-2', '00000000-0000-0000-0000-0000000e000a') $$,
  'and sends it again, naming a League that it hosts'
);
select results_eq(
  $$ select organization_id, role::text, league_id, secret_hash from invitation where email = 'both@invite.test' order by 1 $$,
  $$ values
       (9011, 'placer', null::integer, 'hash-high-1'),
       (9012, 'timekeeper', 9903, 'hash-club-2') $$,
  'sending again replaces only that Organization''s own Invitation'
);
select throws_ok(
  $$ select public.send_invitation(9011, 'z@invite.test', 'placer', 9903, 'hash-z', '00000000-0000-0000-0000-0000000e000a') $$,
  '22023', 'That league does not exist',
  'a League of another Organization in the Association cannot be named'
);
select throws_ok(
  $$ select public.send_invitation(9012, 'z@invite.test', null, null, 'hash-z', '00000000-0000-0000-0000-0000000e00a1') $$,
  '42501', 'Only an Admin can invite Members',
  'an ordinary Member cannot invite to the second Organization either'
);
select throws_ok(
  $$ select public.send_invitation(999999, 'z@invite.test', null, null, 'hash-z', '00000000-0000-0000-0000-0000000e000a') $$,
  '42501', 'Only an Admin can invite Members',
  'nobody can invite to an Organization that does not exist'
);
select lives_ok(
  $$ select public.send_invitation(9012, 'member@invite.test', null, null, 'hash-member-club', '00000000-0000-0000-0000-0000000e000a') $$,
  'a Member of another Organization can be invited'
);

-- Who sees and cancels them, in the browser.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000e000a", "role": "authenticated", "email": "admin-a@invite.test"}';
select results_eq(
  $$ select organization_id, email from invitation where accepted_at is null and cancelled_at is null and expires_at > now() order by 1, 2 $$,
  $$ values (9011, 'both@invite.test'), (9012, 'both@invite.test'), (9012, 'member@invite.test') $$,
  'an Association Admin reads the open Invitations of every Organization in their Association'
);

-- The test's own copy of the id, since the others can't read it.
reset role;
create temporary table club_invitation as
  select id from invitation where secret_hash = 'hash-member-club';
grant select on club_invitation to anon, authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000e00a1", "role": "authenticated", "email": "member@invite.test"}';
select is_empty($$ select 1 from invitation $$, 'a Member who isn''t an Admin cannot read Invitations');
select throws_ok(
  $$ select public.cancel_invitation((select id from club_invitation)) $$,
  'P0002', 'No such pending invitation',
  'nor cancel one, even their own'
);
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000e000b", "role": "authenticated", "email": "admin-b@invite.test"}';
select throws_ok(
  $$ select public.cancel_invitation((select id from club_invitation)) $$,
  'P0002', 'No such pending invitation',
  'another Association''s Admin cannot cancel one'
);
select is_empty(
  $$ select 1 from invitation where organization_id in (9011, 9012) $$,
  'nor read one'
);
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select id from invitation $$,
  '42501', null,
  'nobody signed out can read Invitations'
);
select throws_ok(
  $$ select public.cancel_invitation((select id from club_invitation)) $$,
  '42501', null,
  'nobody signed out can cancel one'
);

reset role;
set local role service_role;
select results_eq(
  $$ select landing_association_id, landing_role::text, landing_league_id from public.accept_invitation('hash-club-2', '00000000-0000-0000-0000-0000000e00c5') $$,
  $$ values (901, 'timekeeper', 9903) $$,
  'the second Organization''s Invitation is accepted'
);
reset role;
select results_eq(
  $$ select organization_id, is_admin from organization_member where user_id = '00000000-0000-0000-0000-0000000e00c5' $$,
  $$ values (9012, false) $$,
  'accepting makes someone a Member of the inviting Organization only'
);

set local role service_role;
select lives_ok(
  $$ select public.accept_invitation('hash-high-1', '00000000-0000-0000-0000-0000000e00c5') $$,
  'the first Organization''s Invitation is still open, and is accepted too'
);
reset role;
select results_eq(
  $$ select organization_id, role::text from default_team_member where user_id = '00000000-0000-0000-0000-0000000e00c5' $$,
  $$ values (9011, 'placer') $$,
  'a Role on the Default team is on the inviting Organization''s'
);

select * from finish();
rollback;
