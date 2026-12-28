import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { findLeague } from "@/lib/access/league-access";
import type { LeagueNames } from "@/lib/leagues/address";
import { NoAccess } from "@/components/leagues/no-access";
import {
  StartList,
  type StartListEntry,
} from "@/components/leagues/start-list";

export default function StartListPage({
  params,
}: {
  params: Promise<LeagueNames>;
}) {
  return (
    <Suspense
      fallback={<p className="text-muted-foreground">Loading start list…</p>}
    >
      <StartListSection params={params} />
    </Suspense>
  );
}

async function StartListSection({ params }: { params: Promise<LeagueNames> }) {
  const found = await findLeague(await params);
  if (!found || !canUse(found.access, "start-list")) return <NoAccess />;
  const { ref } = found;
  const { leagueId } = ref;

  const supabase = await createClient();
  const { data: entries, error } = await supabase
    .from("entry")
    .select(
      "athlete_no, run_heat, swim_heat, swim_lane, age_category_code, athlete(full_name, gender)",
    )
    .eq("league_id", leagueId)
    .order("run_heat")
    .order("athlete_no");

  if (error) {
    return <p className="text-sm text-destructive">{error.message}</p>;
  }

  const committed: StartListEntry[] = (entries ?? []).map((entry) => ({
    athleteNo: entry.athlete_no,
    fullName: entry.athlete?.full_name ?? "",
    gender: entry.athlete?.gender ?? "",
    ageCategoryCode: entry.age_category_code,
    runHeat: entry.run_heat,
    swimHeat: entry.swim_heat,
    swimLane: entry.swim_lane,
  }));

  return <StartList league={ref} committed={committed} />;
}
