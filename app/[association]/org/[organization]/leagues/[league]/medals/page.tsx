import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { findLeague } from "@/lib/access/league-access";
import type { LeagueNames } from "@/lib/leagues/address";
import { getMedalBoard } from "@/lib/medals/query";
import { NoAccess } from "@/components/leagues/no-access";
import { MedalsBoard } from "@/components/medals/medals-board";

export default function MedalsPage({
  params,
}: {
  params: Promise<LeagueNames>;
}) {
  return (
    <Suspense
      fallback={<p className="text-muted-foreground">Loading medals…</p>}
    >
      <Medals params={params} />
    </Suspense>
  );
}

async function Medals({ params }: { params: Promise<LeagueNames> }) {
  const found = await findLeague(await params);
  if (!found || !canUse(found.access, "medals")) return <NoAccess />;
  const { ref } = found;
  const { leagueId } = ref;

  const supabase = await createClient();
  const groups = await getMedalBoard(supabase, leagueId);

  return <MedalsBoard league={ref} groups={groups} />;
}
