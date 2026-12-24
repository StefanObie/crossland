"use client";

import { leagueAddress } from "@/lib/leagues/address";
import { DownloadIcon } from "lucide-react";

import { hasBothTimes, type ExportPreviewRow } from "@/lib/export/select-rows";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";

export function ExportPreview({
  associationId,
  leagueId,
  leagueName,
  rows,
  excludedCount,
  openHeatAthleteCount,
  openHeats,
}: {
  associationId: number;
  leagueId: number;
  leagueName: string;
  rows: ExportPreviewRow[];
  excludedCount: number;
  openHeatAthleteCount: number;
  openHeats: number[];
}) {
  const openHeatsNotice = openHeatAthleteCount > 0 && (
    <p className="text-sm text-muted-foreground">
      {openHeatAthleteCount}{" "}
      {openHeatAthleteCount === 1 ? "athlete is" : "athletes are"} left out
      because {openHeats.length === 1 ? "heat" : "heats"} {openHeats.join(", ")}{" "}
      {openHeats.length === 1 ? "isn't" : "aren't"} closed. Save a heat&apos;s
      reconciliation to close it.
    </p>
  );

  if (rows.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No results to export yet</EmptyTitle>
          {excludedCount > 0 ? (
            <EmptyDescription>
              {`${excludedCount} ${excludedCount === 1 ? "athlete is" : "athletes are"} in closed heats, but none have a swim or run time recorded.`}
            </EmptyDescription>
          ) : (
            openHeatAthleteCount === 0 && (
              <EmptyDescription>
                Import a start list and capture some results first.
              </EmptyDescription>
            )
          )}
          {openHeatsNotice}
        </EmptyHeader>
      </Empty>
    );
  }

  const missingSwim = rows.filter((row) => row.swimTime === null).length;
  const missingRun = rows.filter((row) => row.runTime === null).length;
  const notInXml = rows.filter((row) => !hasBothTimes(row)).length;
  const xmlIsEmpty = notInXml === rows.length;
  const nonOk = rows.filter(
    (row) => isFlagged(row.swimStatus) || isFlagged(row.runStatus),
  ).length;
  const offRoster = rows.filter((row) => row.ranInHeat !== null).length;
  const inOtherHeats = rows.filter(
    (row) => row.otherRunHeats.length > 0,
  ).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{leagueName}</span>
          <Badge variant="secondary">{rows.length} athletes</Badge>
          {missingSwim > 0 && (
            <Badge variant="outline">{missingSwim} missing swim</Badge>
          )}
          {missingRun > 0 && (
            <Badge variant="outline">{missingRun} missing run</Badge>
          )}
          {notInXml > 0 && (
            <Badge variant="outline">{notInXml} not in XML</Badge>
          )}
          {nonOk > 0 && <Badge variant="outline">{nonOk} dns/dnf/dq</Badge>}
          {offRoster > 0 && (
            <Badge variant="outline">{offRoster} ran in another heat</Badge>
          )}
          {inOtherHeats > 0 && (
            <Badge variant="destructive">
              {inOtherHeats} with runs in more than one heat
            </Badge>
          )}
          {excludedCount > 0 && (
            <Badge variant="outline">{excludedCount} with no times</Badge>
          )}
          {openHeatAthleteCount > 0 && (
            <Badge variant="destructive">
              {openHeatAthleteCount} in open{" "}
              {openHeats.length === 1 ? "heat" : "heats"}
            </Badge>
          )}
        </div>

        <div className="flex gap-2">
          {xmlIsEmpty ? (
            <Button disabled>
              <DownloadIcon />
              Download XML
            </Button>
          ) : (
            <Button asChild>
              <a
                href={leagueAddress({ associationId, leagueId }, "export-xml")}
              >
                <DownloadIcon />
                Download XML
              </a>
            </Button>
          )}
          <Button asChild variant="outline">
            <a href={leagueAddress({ associationId, leagueId }, "export-xlsx")}>
              <DownloadIcon />
              Download Excel
            </a>
          </Button>
        </div>
      </div>

      {openHeatsNotice}

      <p className="text-sm text-muted-foreground">
        Every recorded time is exported as recorded, including dns, dnf and dq.
        The XML holds only athletes with both a swim and a run time. The Excel
        file holds everyone below.
      </p>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Athlete no</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Swim</TableHead>
            <TableHead>Run</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.athleteNo}>
              <TableCell className="font-mono">{row.athleteNo}</TableCell>
              <TableCell>{row.fullName}</TableCell>
              <TableCell className="font-mono">
                {row.swimTime ?? (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="font-mono">
                {row.runTime ?? (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="flex flex-wrap gap-1">
                {!hasBothTimes(row) && (
                  <Badge variant="outline">not in XML</Badge>
                )}
                {isFlagged(row.swimStatus) && (
                  <Badge variant="outline">swim {row.swimStatus}</Badge>
                )}
                {isFlagged(row.runStatus) && (
                  <Badge variant="outline">run {row.runStatus}</Badge>
                )}
                {row.ranInHeat !== null && (
                  <Badge variant="outline">ran in heat {row.ranInHeat}</Badge>
                )}
                {row.otherRunHeats.length > 0 && (
                  <Badge variant="destructive">
                    also heat {row.otherRunHeats.join(", ")}
                  </Badge>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function isFlagged(status: string | null) {
  return status !== null && status !== "ok";
}
