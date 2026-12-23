import { Suspense } from "react";
import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { getLeagueAccess } from "@/lib/access/league-access";
import { NoAccess } from "@/components/leagues/no-access";
import { ResultsSettings } from "@/components/leagues/results-settings";

export default function LeagueSettingsPage({
  params,
}: {
  params: Promise<{ associationId: string; leagueId: string }>;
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
  params: Promise<{ associationId: string; leagueId: string }>;
}) {
  const { associationId, leagueId } = await params;
  const associationIdNum = Number(associationId);
  const leagueIdNum = Number(leagueId);
  if (!Number.isInteger(associationIdNum) || !Number.isInteger(leagueIdNum)) {
    notFound();
  }

  const access = await getLeagueAccess(associationIdNum, leagueIdNum);
  if (!access || !canUse(access, "results")) return <NoAccess />;

  const supabase = await createClient();
  const { data: league, error: leagueError } = await supabase
    .from("league")
    .select("visibility, results_slug")
    .eq("id", leagueIdNum)
    .maybeSingle();
  if (leagueError) throw new Error(leagueError.message);
  if (!league) return <NoAccess />;

  return (
    <ResultsSettings
      associationId={associationIdNum}
      leagueId={leagueIdNum}
      visibility={league.visibility}
      slug={league.results_slug}
    />
  );
}
