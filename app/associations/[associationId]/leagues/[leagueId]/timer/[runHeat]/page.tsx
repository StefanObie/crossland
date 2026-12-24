import { Suspense } from "react";
import { notFound } from "next/navigation";

import { heatRosterSize } from "@/lib/capture/screen-state";
import { toHeatClosed } from "@/lib/capture/heat-closed";
import { createClient } from "@/lib/supabase/server";
import { canUse, heatModes } from "@/lib/access/roles";
import { getLeagueAccess } from "@/lib/access/league-access";
import { NoAccess } from "@/components/leagues/no-access";
import { TimeCapture } from "@/components/capture/time-capture";

export default function TimerHeatPage({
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
      <TimerHeatSection params={params} />
    </Suspense>
  );
}

async function TimerHeatSection({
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
  if (!access || !canUse(access, "timer")) return <NoAccess />;

  const supabase = await createClient();

  const [
    { data: entries, error: entriesError },
    { data: captures, error: capturesError },
    { data: leagueRace, error: leagueRaceError },
    { data: checkIns, error: checkInsError },
  ] = await Promise.all([
    supabase
      .from("entry")
      .select("athlete_no, run_heat")
      .eq("league_id", leagueIdNum),
    supabase
      .from("time_capture")
      .select(
        "id, league_id, run_heat, seq, elapsed_time, is_placeholder, voided, void_reason, captured_at, device_id",
      )
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum)
      .order("seq"),
    supabase
      .from("league_race")
      .select("started_at, device_id, closed_at, closed_by")
      .eq("league_id", leagueIdNum)
      .eq("run_heat", runHeatNum)
      .maybeSingle(),
    // Shown as advice beside the finished count; never limits a capture.
    supabase
      .from("call_room_check_in")
      .select("athlete_no, run_heat")
      .eq("league_id", leagueIdNum),
  ]);
  if (capturesError) throw new Error(capturesError.message);

  const error = entriesError ?? checkInsError;
  if (error) return <p className="text-sm text-destructive">{error.message}</p>;

  const heats = [...new Set((entries ?? []).map((e) => e.run_heat))];
  const rosterSize = heatRosterSize(
    (entries ?? []).map((e) => e.run_heat),
    runHeatNum,
  );

  if (!heats.includes(runHeatNum)) {
    return (
      <p className="text-sm text-muted-foreground">
        No athletes assigned to run heat {runHeatNum}.
      </p>
    );
  }

  return (
    <TimeCapture
      associationId={associationIdNum}
      leagueId={leagueIdNum}
      runHeat={runHeatNum}
      modes={heatModes(access)}
      heats={heats}
      rosterSize={rosterSize}
      rosterAthleteNos={(entries ?? [])
        .filter((e) => e.run_heat === runHeatNum)
        .map((e) => e.athlete_no)}
      remoteCheckIns={(checkIns ?? []).map((c) => ({
        athleteNo: c.athlete_no,
        runHeat: c.run_heat,
      }))}
      remoteCaptures={captures ?? []}
      remoteLeagueRace={
        leagueRace
          ? {
              started_at: leagueRace.started_at,
              device_id: leagueRace.device_id,
            }
          : null
      }
      remoteHeatClosed={leagueRaceError ? undefined : toHeatClosed(leagueRace)}
    />
  );
}
