import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { findLeague } from "@/lib/access/league-access";
import type { LeagueNames } from "@/lib/leagues/address";
import { buildResultsXlsx } from "@/lib/export/build-xlsx";
import { getExportData } from "@/lib/export/query";

export async function GET(
  _request: Request,
  { params }: { params: Promise<LeagueNames> },
) {
  const found = await findLeague(await params);
  if (!found || !canUse(found.access, "export")) {
    return NextResponse.json({ error: "No access" }, { status: 403 });
  }
  const { leagueId } = found.ref;

  const supabase = await createClient();
  const { rows, leagueDate } = await getExportData(supabase, leagueId);

  if (rows.length === 0) {
    return NextResponse.json(
      { error: "No results to export" },
      { status: 409 },
    );
  }

  const xlsx = await buildResultsXlsx(rows);
  const suffix = leagueDate ?? String(leagueId);

  return new NextResponse(new Uint8Array(xlsx), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="league-${leagueId}-${suffix}.xlsx"`,
    },
  });
}
