import { Suspense } from "react";
import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { getLeagueAccess } from "@/lib/access/league-access";
import { getMedalBoard } from "@/lib/medals/query";
import { NoAccess } from "@/components/leagues/no-access";
import { MedalsBoard } from "@/components/medals/medals-board";

export default function MedalsPage({
  params,
}: {
  params: Promise<{ associationId: string; leagueId: string }>;
}) {
  return (
    <Suspense
      fallback={<p className="text-muted-foreground">Loading medals…</p>}
    >
      <Medals params={params} />
    </Suspense>
  );
}

async function Medals({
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
  if (!access || !canUse(access, "medals")) return <NoAccess />;

  const supabase = await createClient();
  const groups = await getMedalBoard(supabase, leagueIdNum);

  return (
    <MedalsBoard
      league={{ associationId: associationIdNum, leagueId: leagueIdNum }}
      groups={groups}
    />
  );
}
