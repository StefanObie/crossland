import { Suspense } from "react";
import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { getLeagueAccess } from "@/lib/access/league-access";
import { AddTeamMember } from "@/components/leagues/add-team-member";
import { NoAccess } from "@/components/leagues/no-access";
import { TeamRoles } from "@/components/associations/team-roles";
import { loadAssociationAdmins } from "@/lib/associations/association-admins";
import { teamRows } from "@/lib/associations/team-rows";
import { removeFromTeam, setTeamRole } from "@/lib/leagues/team-actions";

export default function LeagueTeamPage({
  params,
}: {
  params: Promise<{ associationId: string; leagueId: string }>;
}) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading team…</p>}>
      <LeagueTeamSection params={params} />
    </Suspense>
  );
}

async function LeagueTeamSection({
  params,
}: {
  params: Promise<{ associationId: string; leagueId: string }>;
}) {
  const { associationId, leagueId } = await params;
  const associationIdNum = Number(associationId);
  const leagueIdNum = Number(leagueId);
  if (!Number.isInteger(associationIdNum) || !Number.isInteger(leagueIdNum)) {
    notFound();
  }

  const access = await getLeagueAccess(associationIdNum, leagueIdNum);
  if (!access || !canUse(access, "team")) return <NoAccess />;

  const supabase = await createClient();
  const { data: league, error: leagueError } = await supabase
    .from("league")
    .select("organization_id, name")
    .eq("id", leagueIdNum)
    .maybeSingle();
  if (leagueError) throw new Error(leagueError.message);
  if (!league) return <NoAccess />;

  const [
    { data: members, error },
    { data: team, error: teamError },
    associationAdmins,
  ] = await Promise.all([
    supabase.rpc("organization_members", {
      target_organization_id: league.organization_id,
    }),
    supabase
      .from("league_team_member")
      .select("user_id, role")
      .eq("league_id", leagueIdNum)
      .is("ended_at", null),
    loadAssociationAdmins(associationIdNum),
  ]);
  if (teamError) throw new Error(teamError.message);

  if (error) {
    return <p className="text-sm text-destructive">{error.message}</p>;
  }

  const ref = { associationId: associationIdNum, leagueId: leagueIdNum };
  const rows = teamRows(members ?? [], team ?? [], associationAdmins);
  const setRole = setTeamRole.bind(null, ref);

  return (
    <TeamRoles
      title="League team"
      action={
        <AddTeamMember
          organization={{
            id: league.organization_id,
            associationId: associationIdNum,
          }}
          league={{ id: leagueIdNum, name: league.name }}
          candidates={rows
            .filter((row) => !row.isAdmin && row.roles.length === 0)
            .map(({ userId, email }) => ({ userId, email }))}
          setRole={setRole}
        />
      }
      description={
        <>
          Only the Members on this league&apos;s team, and the
          association&apos;s Admins, can open it. Officials can do everything
          but manage the team; Timekeepers use the Timer screen, Placers the
          Position screen, and Callers the Call room screen.
        </>
      }
      rows={rows.filter((row) => row.isAdmin || row.roles.length > 0)}
      setRole={setRole}
      remove={removeFromTeam.bind(null, ref)}
    />
  );
}
