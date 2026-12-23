-- Which database functions the browser can call (#21).
--
-- A security definer function runs with elevated rights, and the browser can
-- call any function in public that anon or authenticated may execute. One
-- added by accident, or one that trusts the browser for who is calling or for
-- a secret, breaks nothing else: that is how any Admin could once sign in as
-- anyone they invited (ADR 0003). So adding one is a deliberate edit here.

begin;
create extension if not exists pgtap with schema extensions;

select plan(2);

create temporary view browser_function as
  select * from (
    select
      format('%s(%s)', p.proname, oidvectortypes(p.proargtypes)) as signature,
      p.prosecdef,
      coalesce(p.proallargtypes, p.proargtypes::oid[]) as argtypes,
      p.proargnames,
      p.proargmodes,
      has_function_privilege('anon', p.oid, 'execute') as anon,
      has_function_privilege('authenticated', p.oid, 'execute') as authenticated
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
  ) f
  where anon or authenticated;

-- "Extra records" are functions the browser can call that aren't listed, and
-- "Missing records" are listed ones it can no longer call that way. The two
-- booleans are anon and authenticated.
select set_eq(
  $$ select signature, anon, authenticated from browser_function where prosecdef $$,
  $$ values
    ('cancel_invitation(uuid)', false, true),
    ('check_in_late_entry(integer, integer, integer)', false, true),
    ('correct_athlete_age(integer, integer, integer)', false, true),
    ('create_organization(text)', false, true),
    ('featured_league()', true, true),
    ('latest_age_groups(integer, integer[])', false, true),
    ('league_medals(integer)', false, true),
    ('league_results(text)', true, true),
    ('my_pending_invitations()', false, true),
    ('organization_members(integer)', false, true),
    ('remove_member(integer, uuid)', false, true),
    ('save_athlete_ages(integer, integer, jsonb)', false, true),
    ('save_reconciliation(integer, integer, jsonb)', false, true),
    ('set_late_entry_age(integer, integer, integer)', false, true),
    ('set_member_admin(integer, uuid, boolean)', false, true),
    ('set_pool_length(integer, integer)', false, true)
  $$,
  'only the listed security definer functions can be called from the browser'
);

-- The caller's identity comes from auth.uid(), and a secret is passed only to
-- a function that service_role alone may execute. So an input parameter is
-- refused if its name suggests an identity or a secret, or if it has no name to
-- judge it by. Any name with user_id or caller in it is refused, even one that
-- means the Caller Role. Only member_user_id is let through: it names the
-- Member being changed, not the caller. Case doesn't matter, and output columns
-- (modes o and t) don't count. argtypes gives every parameter a row, as
-- proargnames is null when none is named.
select is_empty(
  $$ select f.signature, coalesce(nullif(a.name, ''), '(unnamed)')
       from browser_function f
       cross join unnest(f.argtypes, f.proargnames, f.proargmodes)
         as a(type, name, mode)
      where coalesce(a.mode, 'i') in ('i', 'b', 'v')
        and (
          coalesce(a.name, '') = ''
          or a.name ~* 'secret|hash|token|password|inviter|accepting_user|caller'
          or (a.name ~* 'user_id' and lower(a.name) <> 'member_user_id')
        )
  $$,
  'no function the browser can call has an unnamed parameter, or one named for an identity or a secret'
);

select * from finish();
rollback;
