import { Suspense } from "react";
import { notFound } from "next/navigation";

import { toHeatClosed } from "@/lib/capture/heat-closed";
import type { RunStatus } from "@/lib/reconcile/join";
import { createClient } from "@/lib/supabase/server";
import { canUse, heatModes } from "@/lib/access/roles";
import { getLeagueAccess } from "@/lib/access/league-access";
import { loadAssociationAthletes } from "@/lib/leagues/association-athletes";
import { NoAccess } from "@/components/leagues/no-access";
import { ResultsLink } from "@/components/leagues/results-link";
import { Reconcile } from "@/components/capture/reconcile";

export default function ReconcileHeatPage({
  params,
}: {
  params: Promise<{
    associationId: string;
    leagueId: string;
    runHeat: string;
  }>;
}) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading heat…</p>}>
      <ReconcileHeatSection params={params} />
    </Suspense>
  );
}

async function ReconcileHeatSection({
  params,
}: {
  params: Promise<{
    associationId: string;
    leagueId: string;
    runHeat: string;
  }>;
}) {
  const { associationId, leagueId, runHeat } = await params;
  const associationIdNum = Number(associationId);
  const leagueIdNum = Number(leagueId);
  const runHeatNum = Number(runHeat);
  if (
    !Number.isInteger(associationIdNum) ||
    !Number.isInteger(leagueIdNum) ||
    !Number.isInteger(runHeatNum)
  ) {
    notFound();
  }

  const access = await getLeagueAccess(associationIdNum, leagueIdNum);
  if (!access || !canUse(access, "reconcile")) return <NoAccess />;

  const supabase = await createClient();

  const [
    { data: leagueEntries, error: entriesError },
    { data: positionCaptures, error: positionCapturesError },
    { data: timeCaptures, error: timeCapturesError },
    { data: runResults, error: runResultsError },
    { data: leagueRunResults, error: leagueRunResultsError },
    { data: notes, error: notesError },
    { data: leagueRace, error: leagueRaceError },
    { data: league, error: leagueError },
    { data: team, error: teamError },
    { data: checkIns, error: checkInsError },
    { data: associationAthletes, error: athletesError },
    { data: savedReconciliation, error: reconciliationError },
  ] = await Promise.all([
    // Whole league, not just this heat: reassigning an athlete or logging
    // one who ran outside their assigned heat needs to search past
    // this heat's own roster.
    supabase
      .from("entry")
      .select("athlete_no, run_heat, athlete(full_name)")
      .eq("league_id", leagueIdNum),
    supabase
      .from("position_capture")
      .select(
        "id, position, athlete_no, voided, void_reason, scanned_at, device_id, author_id",
      )
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum)
      .order("position"),
    supabase
      .from("time_capture")
      .select(
        "id, seq, elapsed_time, is_placeholder, voided, void_reason, captured_at, device_id, author_id",
      )
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum)
      .order("seq"),
    supabase
      .from("run_result")
      .select(
        "athlete_no, run_time, status, source, overridden_by, override_reason",
      )
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum),
    // The League's Run results in every other heat: the athletes on the Heat
    // roster and in the table are checked against them, and the table
    // changes as the Official edits it.
    supabase
      .from("run_result")
      .select("athlete_no, run_heat, run_time, status")
      .eq("league_id", leagueIdNum)
      .neq("run_heat", runHeatNum),
    // Operator notes for this heat, oldest first: a later note correcting
    // an earlier one has to read after it (#19).
    supabase
      .from("operator_note")
      .select("id, anchor, screen, body, created_at")
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum)
      .order("created_at"),
    supabase
      .from("league_race")
      .select("closed_at, closed_by")
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum)
      .maybeSingle(),
    supabase
      .from("league")
      .select("name, association_id")
      .eq("id", leagueIdNum)
      .maybeSingle(),
    supabase
      .from("league_team_member")
      .select("user_id")
      .eq("league_id", leagueIdNum)
      .is("ended_at", null),
    // Whole league: a check-in at another heat is a hint for this one.
    supabase
      .from("call_room_check_in")
      .select("athlete_no, run_heat")
      .eq("league_id", leagueIdNum),
    // Any athlete of the Association can be assigned; one not on the Start
    // list becomes a Late entry when the heat is saved.
    loadAssociationAthletes(supabase, associationIdNum),
    // The heat's saved Reconciliation, which it opens from once saved
    // (ADR 0006).
    supabase
      .from("reconciliation_row")
      .select(
        "athlete_no, run_time, status, position_capture_id, time_capture_id",
      )
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum)
      .order("row_no"),
  ]);
  if (positionCapturesError) throw new Error(positionCapturesError.message);
  if (timeCapturesError) throw new Error(timeCapturesError.message);
  if (runResultsError) throw new Error(runResultsError.message);
  if (leagueRunResultsError) throw new Error(leagueRunResultsError.message);
  if (notesError) throw new Error(notesError.message);
  if (leagueError) throw new Error(leagueError.message);
  if (teamError) throw new Error(teamError.message);
  if (checkInsError) throw new Error(checkInsError.message);

  // Who can still capture on the League, to flag captures by anyone who
  // has since left its team (#36): the team, and the Association's Admins of
  // either kind.
  const [{ data: organizationAdmins }, { data: associationAdmins }] = league
    ? await Promise.all([
        supabase
          .from("organization_member")
          .select("user_id, organization!inner(association_id)")
          .eq("organization.association_id", league.association_id)
          .eq("is_admin", true),
        supabase
          .from("association_admin")
          .select("user_id")
          .eq("association_id", league.association_id),
      ])
    : [{ data: [] }, { data: [] }];
  const admins =
    organizationAdmins && associationAdmins
      ? [...organizationAdmins, ...associationAdmins]
      : null;
  const onTeam = [...(team ?? []), ...(admins ?? [])].map((m) => m.user_id);

  if (entriesError) {
    return <p className="text-sm text-destructive">{entriesError.message}</p>;
  }
  if (athletesError) {
    return <p className="text-sm text-destructive">{athletesError.message}</p>;
  }
  // Opening a saved heat from its Captures would hide its fixes, and saving
  // it again would undo them.
  if (reconciliationError) {
    return (
      <p className="text-sm text-destructive">{reconciliationError.message}</p>
    );
  }

  const heats = [...new Set((leagueEntries ?? []).map((e) => e.run_heat))];
  if (!heats.includes(runHeatNum)) {
    return (
      <p className="text-sm text-muted-foreground">
        No athletes assigned to run heat {runHeatNum}.
      </p>
    );
  }

  const sortedHeats = [...heats].sort((a, b) => a - b);

  const leagueRoster = (leagueEntries ?? []).map((e) => ({
    athleteNo: e.athlete_no,
    fullName: e.athlete?.full_name ?? `Athlete ${e.athlete_no}`,
    runHeat: e.run_heat,
  }));
  const roster = (leagueEntries ?? [])
    .filter((e) => e.run_heat === runHeatNum)
    .map((e) => ({
      athleteNo: e.athlete_no,
      fullName: e.athlete?.full_name ?? `Athlete ${e.athlete_no}`,
    }));

  return (
    <>
      <div className="px-4 pt-2">
        <ResultsLink
          associationId={associationIdNum}
          leagueId={leagueIdNum}
          isAdmin={access.isAdmin}
        />
      </div>
      <Reconcile
        associationId={associationIdNum}
        leagueId={leagueIdNum}
        runHeat={runHeatNum}
        modes={heatModes(access)}
        heats={sortedHeats}
        roster={roster}
        leagueRoster={leagueRoster}
        athletes={associationAthletes}
        checkIns={(checkIns ?? []).map((c) => ({
          athleteNo: c.athlete_no,
          runHeat: c.run_heat,
        }))}
        remotePositionCaptures={positionCaptures ?? []}
        remoteTimeCaptures={timeCaptures ?? []}
        remoteRunResults={runResults ?? []}
        remoteReconciliation={savedReconciliation ?? []}
        remoteNotes={notes ?? []}
        remoteHeatClosed={
          leagueRaceError ? undefined : toHeatClosed(leagueRace)
        }
        otherHeatResults={(leagueRunResults ?? []).map((r) => ({
          athleteNo: r.athlete_no,
          runHeat: r.run_heat,
          runTime: r.run_time,
          status: r.status as RunStatus,
        }))}
        onTeam={team && admins ? onTeam : undefined}
      />
    </>
  );
}
