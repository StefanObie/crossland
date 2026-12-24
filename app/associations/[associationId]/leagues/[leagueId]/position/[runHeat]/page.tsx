import { Suspense } from "react";
import { notFound } from "next/navigation";

import { toHeatClosed } from "@/lib/capture/heat-closed";
import { createClient } from "@/lib/supabase/server";
import { loadAssociationAthletes } from "@/lib/leagues/association-athletes";
import { canUse, heatModes } from "@/lib/access/roles";
import { getLeagueAccess } from "@/lib/access/league-access";
import { NoAccess } from "@/components/leagues/no-access";
import { PositionCapture } from "@/components/capture/position-capture";

export default function PositionHeatPage({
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
      <PositionHeatSection params={params} />
    </Suspense>
  );
}

async function PositionHeatSection({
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
  if (!access || !canUse(access, "position")) return <NoAccess />;

  const supabase = await createClient();

  const [
    { data: leagueEntries, error: entriesError },
    { data: captures, error: capturesError },
    { data: leagueRace, error: leagueRaceError },
    { data: associationAthletes, error: athletesError },
    { data: checkIns, error: checkInsError },
  ] = await Promise.all([
    // Whole league, not just this heat: an operator can log an athlete who
    // ran in the wrong heat (confirmed on the capture screen) — reassigning
    // them to the correct heat happens later, in reconciliation.
    supabase
      .from("entry")
      .select("athlete_no, run_heat, athlete(full_name)")
      .eq("league_id", leagueIdNum),
    supabase
      .from("position_capture")
      .select(
        "id, league_id, run_heat, position, athlete_no, voided, void_reason, scanned_at, device_id",
      )
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum)
      .order("position"),
    supabase
      .from("league_race")
      .select("closed_at, closed_by")
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum)
      .maybeSingle(),
    // Any athlete of the Association can be captured (a Late entry is made
    // for them in reconciliation), so the lookup has them all for offline.
    loadAssociationAthletes(supabase, associationIdNum),
    // Shown as advice; an athlete Not checked in is captured as usual.
    supabase
      .from("call_room_check_in")
      .select("athlete_no, run_heat")
      .eq("league_id", leagueIdNum),
  ]);
  if (capturesError) throw new Error(capturesError.message);

  if (entriesError) {
    return <p className="text-sm text-destructive">{entriesError.message}</p>;
  }
  if (athletesError) {
    return <p className="text-sm text-destructive">{athletesError.message}</p>;
  }
  if (checkInsError) {
    return <p className="text-sm text-destructive">{checkInsError.message}</p>;
  }

  const leagueRoster = (leagueEntries ?? []).map((e) => ({
    athleteNo: e.athlete_no,
    fullName: e.athlete?.full_name ?? "",
    runHeat: e.run_heat,
  }));

  if (!leagueRoster.some((a) => a.runHeat === runHeatNum)) {
    return (
      <p className="text-sm text-muted-foreground">
        No athletes assigned to run heat {runHeatNum}.
      </p>
    );
  }

  const heats = [...new Set(leagueRoster.map((a) => a.runHeat))].sort(
    (a, b) => a - b,
  );

  return (
    <PositionCapture
      associationId={associationIdNum}
      leagueId={leagueIdNum}
      runHeat={runHeatNum}
      modes={heatModes(access)}
      heats={heats}
      leagueRoster={leagueRoster}
      athletes={associationAthletes}
      remoteCaptures={captures ?? []}
      remoteCheckIns={(checkIns ?? []).map((c) => ({
        athleteNo: c.athlete_no,
        runHeat: c.run_heat,
      }))}
      remoteHeatClosed={leagueRaceError ? undefined : toHeatClosed(leagueRace)}
    />
  );
}
