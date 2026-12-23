-- Leaves exactly the grants core.sql writes out. Until now every table and
-- function also kept what Supabase grants by default, such as truncate on
-- tables for anon, which RLS does not cover.
--
-- It revokes everything and grants again, so the result is the same whatever
-- a database started with.

alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;

revoke all on all tables in schema public from anon, authenticated, service_role;
revoke all on all sequences in schema public from anon, authenticated, service_role;
revoke all on all functions in schema public from public, anon, authenticated, service_role;

grant select, delete on public.athlete to authenticated;
grant select, insert on public.audit_log to authenticated;
grant select, insert, update, delete on public.call_room_check_in to authenticated;
grant select, insert, delete on public.default_team_member to authenticated;
grant select, insert, update, delete on public.entry to authenticated;
grant select on public.invitation to service_role;
grant select, insert, update, delete on public.league to authenticated;
grant select, insert, update, delete on public.league_folder to authenticated;
grant select, insert, update, delete on public.league_race to authenticated;
grant select, insert, update on public.league_team_member to authenticated;
grant select, insert, update, delete on public.medal_presentation to authenticated;
grant select, insert on public.operator_note to authenticated;
grant select on public.organization to authenticated;
grant select on public.organization_member to authenticated;
grant select on public.points_table to authenticated;
grant select, insert, update on public.position_capture to authenticated;
grant select on public.reconciliation_row to authenticated;
grant select on public.run_result to authenticated;
grant select, insert, update, delete on public.swim_call_room_check_in to authenticated;
grant select, insert, update, delete on public.swim_folder to authenticated;
grant select, insert, update, delete on public.swim_result to authenticated;
grant select, insert, update on public.time_capture to authenticated;

grant insert (organization_id, athlete_no, full_name, gender) on public.athlete to authenticated;
grant update (organization_id, athlete_no, full_name, gender) on public.athlete to authenticated;
grant select (id, organization_id, email, role, league_id, invited_by, invited_by_email, created_at, expires_at, accepted_at, cancelled_at) on public.invitation to authenticated;

grant execute on function public.accept_invitation(text, uuid) to service_role;
grant execute on function public.cancel_invitation(uuid) to authenticated;
grant execute on function public.check_in_late_entry(integer, integer, integer) to authenticated;
grant execute on function public.correct_athlete_age(integer, integer, integer) to authenticated;
grant execute on function public.create_organization(text) to authenticated;
grant execute on function public.featured_league() to anon, authenticated;
grant execute on function public.latest_age_groups(integer, integer[]) to authenticated;
grant execute on function public.league_medals(integer) to authenticated;
grant execute on function public.league_results(text) to anon, authenticated;
grant execute on function public.my_pending_invitations() to authenticated;
grant execute on function public.organization_members(integer) to authenticated;
grant execute on function public.remove_member(integer, uuid) to authenticated;
grant execute on function public.save_athlete_ages(integer, integer, jsonb) to authenticated;
grant execute on function public.save_reconciliation(integer, integer, jsonb) to authenticated;
grant execute on function public.send_invitation(integer, text, public.league_role, integer, text, uuid) to service_role;
grant execute on function public.set_late_entry_age(integer, integer, integer) to authenticated;
grant execute on function public.set_member_admin(integer, uuid, boolean) to authenticated;
grant execute on function public.set_pool_length(integer, integer) to authenticated;
