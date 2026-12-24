import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { canUse } from "@/lib/access/roles";
import { getLeagueAccess } from "@/lib/access/league-access";
import { buildResultsXml } from "@/lib/export/build-xml";
import { getExportData } from "@/lib/export/query";
import { selectXmlRows } from "@/lib/export/select-rows";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ associationId: string; leagueId: string }> },
) {
  const { associationId, leagueId } = await params;
  const associationIdNum = Number(associationId);
  const leagueIdNum = Number(leagueId);
  if (!Number.isInteger(associationIdNum) || !Number.isInteger(leagueIdNum)) {
    return NextResponse.json({ error: "Invalid address" }, { status: 400 });
  }

  const access = await getLeagueAccess(associationIdNum, leagueIdNum);
  if (!access || !canUse(access, "export")) {
    return NextResponse.json({ error: "No access" }, { status: 403 });
  }

  const supabase = await createClient();
  const { rows, leagueDate } = await getExportData(supabase, leagueIdNum);
  const xmlRows = selectXmlRows(rows);

  if (xmlRows.length === 0) {
    return NextResponse.json(
      { error: "No athlete has both a swim and a run time" },
      { status: 409 },
    );
  }

  const xml = buildResultsXml(xmlRows);
  const suffix = leagueDate ?? String(leagueIdNum);

  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="league-${leagueIdNum}-${suffix}.xml"`,
    },
  });
}
