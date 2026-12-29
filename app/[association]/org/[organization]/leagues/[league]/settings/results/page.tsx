import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { findLeague } from "@/lib/access/league-access";
import type { LeagueNames } from "@/lib/leagues/address";
import { AddressForm } from "@/components/leagues/address-form";
import { NoAccess } from "@/components/leagues/no-access";
import { ResultsSettings } from "@/components/leagues/results-settings";

export default function LeagueSettingsPage({
  params,
}: {
  params: Promise<LeagueNames>;
}) {
  return (
    <Suspense
      fallback={<p className="text-muted-foreground">Loading settings…</p>}
    >
      <LeagueSettingsSection params={params} />
    </Suspense>
  );
}

async function LeagueSettingsSection({
  params,
}: {
  params: Promise<LeagueNames>;
}) {
  const found = await findLeague(await params);
  if (!found || !canUse(found.access, "results")) return <NoAccess />;
  const { ref } = found;
  const { leagueId } = ref;

  const supabase = await createClient();
  const { data: league, error: leagueError } = await supabase
    .from("league")
    .select("visibility, results_slug")
    .eq("id", leagueId)
    .maybeSingle();
  if (leagueError) throw new Error(leagueError.message);
  if (!league) return <NoAccess />;

  return (
    <div className="flex flex-col gap-8">
      <ResultsSettings
        league={ref}
        visibility={league.visibility}
        slug={league.results_slug}
      />
      <AddressForm
        label="League address"
        target={{
          level: "league",
          id: leagueId,
          names: ref.names,
          leagueDate: found.leagueDate,
        }}
      />
    </div>
  );
}
