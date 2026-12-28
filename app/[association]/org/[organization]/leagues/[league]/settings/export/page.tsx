import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { findLeague } from "@/lib/access/league-access";
import type { LeagueNames } from "@/lib/leagues/address";
import { NoAccess } from "@/components/leagues/no-access";
import { getExportData } from "@/lib/export/query";
import { ExportPreview } from "@/components/leagues/export-preview";

export default function ExportPage({
  params,
}: {
  params: Promise<LeagueNames>;
}) {
  return (
    <Suspense
      fallback={<p className="text-muted-foreground">Loading export…</p>}
    >
      <ExportSection params={params} />
    </Suspense>
  );
}

async function ExportSection({ params }: { params: Promise<LeagueNames> }) {
  const found = await findLeague(await params);
  if (!found || !canUse(found.access, "export")) return <NoAccess />;
  const { ref } = found;
  const { leagueId } = ref;

  const supabase = await createClient();
  const { rows, excludedCount, openHeatAthleteCount, openHeats, leagueName } =
    await getExportData(supabase, leagueId);

  return (
    <ExportPreview
      league={ref}
      leagueName={leagueName}
      rows={rows}
      excludedCount={excludedCount}
      openHeatAthleteCount={openHeatAthleteCount}
      openHeats={openHeats}
    />
  );
}
