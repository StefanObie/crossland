import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { findLeague } from "@/lib/access/league-access";
import { leagueAddress, type LeagueNames } from "@/lib/leagues/address";
import { HeatGrid } from "@/components/call-room/heat-grid";
import { NoAccess } from "@/components/leagues/no-access";

export default function CallRoomHeatPickerPage({
  params,
}: {
  params: Promise<LeagueNames>;
}) {
  return (
    <Suspense
      fallback={<p className="text-muted-foreground">Loading heats…</p>}
    >
      <HeatList params={params} />
    </Suspense>
  );
}

async function HeatList({ params }: { params: Promise<LeagueNames> }) {
  const found = await findLeague(await params);
  if (!found || !canUse(found.access, "call-room")) return <NoAccess />;
  const { ref } = found;
  const { leagueId } = ref;

  const supabase = await createClient();
  const { data: entries, error } = await supabase
    .from("entry")
    .select("run_heat")
    .eq("league_id", leagueId)
    .order("run_heat");

  if (error) {
    return <p className="text-sm text-destructive">{error.message}</p>;
  }

  const heats = [...new Set((entries ?? []).map((e) => e.run_heat))];

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-medium">Run call room</h2>
      {heats.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No run heats found — import a start list first.
        </p>
      ) : (
        <HeatGrid
          heats={heats}
          href={(heat) => leagueAddress(ref.names, "call-room", heat)}
        />
      )}
    </div>
  );
}
