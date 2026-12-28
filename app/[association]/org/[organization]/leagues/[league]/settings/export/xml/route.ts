import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { findLeague } from "@/lib/access/league-access";
import type { LeagueNames } from "@/lib/leagues/address";
import { buildResultsXml } from "@/lib/export/build-xml";
import { getExportData } from "@/lib/export/query";
import { selectXmlRows } from "@/lib/export/select-rows";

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
  const xmlRows = selectXmlRows(rows);

  if (xmlRows.length === 0) {
    return NextResponse.json(
      { error: "No athlete has both a swim and a run time" },
      { status: 409 },
    );
  }

  const xml = buildResultsXml(xmlRows);
  const suffix = leagueDate ?? String(leagueId);

  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="league-${leagueId}-${suffix}.xml"`,
    },
  });
}
