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
    ('association_admins(integer)', false, true),
    ('cancel_invitation(uuid)', false, true),
    ('change_address(text, integer, text)', false, true),
    ('check_in_late_entry(integer, integer, integer)', false, true),
    ('correct_athlete_age(integer, integer, integer)', false, true),
    ('create_association(text, sport, boolean)', false, true),
    ('featured_league()', true, true),
    ('has_league_without_role(integer, text)', false, true),
    ('latest_age_categories(integer, integer[])', false, true),
    ('league_medals(integer)', false, true),
    ('league_results(text)', true, true),
    ('leagues_without_role(integer)', false, true),
    ('my_pending_invitations()', false, true),
    ('organization_members(integer)', false, true),
    ('remove_association_admin(integer, uuid)', false, true),
    ('remove_member(integer, uuid)', false, true),
    ('reopen_heat(integer, integer, text)', false, true),
    ('save_athlete_ages(integer, integer, jsonb)', false, true),
    ('save_reconciliation(integer, integer, jsonb, jsonb)', false, true),
    ('set_late_entry_age(integer, integer, integer)', false, true),
    ('set_member_admin(integer, uuid, boolean)', false, true),
    ('set_pool_length(integer, integer)', false, true)
  $$,
  'only the listed security definer functions can be called from the browser'
);

-- The browser may not pass the caller's identity or a secret, so this refuses
-- input parameters named for either, and unnamed ones. member_user_id and
-- removed_user_id are the user being changed, not the caller. argtypes gives unnamed ones a row too.
select is_empty(
  $$ select f.signature, coalesce(nullif(a.name, ''), '(unnamed)')
       from browser_function f
       cross join unnest(f.argtypes, f.proargnames, f.proargmodes)
         as a(type, name, mode)
      where coalesce(a.mode, 'i') in ('i', 'b', 'v')
        and (
          coalesce(a.name, '') = ''
          or a.name ~* 'secret|hash|token|password|inviter|accepting_user|caller_id'
          or (a.name ~* 'user_id' and lower(a.name) not in ('member_user_id', 'removed_user_id'))
        )
  $$,
  'no function the browser can call has an unnamed parameter, or one named for an identity or a secret'
);

select * from finish();
rollback;
