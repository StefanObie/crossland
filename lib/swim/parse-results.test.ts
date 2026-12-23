import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { normaliseTime, parseSwimResults } from "./parse-results";

/**
 * The fixture is invented: every name, athlete number, time and date in it.
 * It has the layout and oddities of a real Time Drops export: column
 * geometry, 30-char truncation, the revised block, disagreeing backups, NS
 * lanes and 0.00 rows. Real exports never go in this public repo.
 */
const FIXTURE = readFileSync(
  join(__dirname, "__fixtures__", "session-results.txt"),
  "utf8",
);

describe("normaliseTime", () => {
  it.each([
    ["54.19", "00:54.19"],
    ["1:23.58", "01:23.58"],
    ["2:31.40", "02:31.40"],
    ["45.60", "00:45.60"],
    ["1:06.00", "01:06.00"],
    ["54.09", "00:54.09"],
  ])("normalises %s to %s (§2 Finding 4)", (raw, expected) => {
    expect(normaliseTime(raw)).toBe(expected);
  });

  it("treats 0.00 as no result, never as a time (§4.6)", () => {
    expect(normaliseTime("0.00")).toBeNull();
    expect(normaliseTime("0:00.00")).toBeNull();
  });

  it("returns null for blank or unparseable input", () => {
    expect(normaliseTime("")).toBeNull();
    expect(normaliseTime("   ")).toBeNull();
    expect(normaliseTime("NS")).toBeNull();
  });

  it("zero-pads so lexicographic sort equals chronological sort", () => {
    const times = ["1:23.58", "54.19", "2:31.40", "45.60"]
      .map((t) => normaliseTime(t))
      .filter((t): t is string => t !== null);
    const lexicographic = [...times].sort();
    const chronological = [...times].sort((a, b) => {
      const cs = (t: string) =>
        Number(t.slice(0, 2)) * 6000 +
        Number(t.slice(3, 5)) * 100 +
        Number(t.slice(6, 8));
      return cs(a) - cs(b);
    });
    expect(lexicographic).toEqual(chronological);
  });
});

describe("parseSwimResults", () => {
  const rows = parseSwimResults(FIXTURE);

  it("parses every result row in the session", () => {
    expect(rows).toHaveLength(102);
  });

  it("ignores console noise, false starts and program updates", () => {
    // The file has "false Start declared!", "User pressed 'PREV HEAT'" and
    // "Meet Program was updated" lines; none are result rows.
    expect(rows.every((r) => r.heat >= 1 && r.lane >= 1)).toBe(true);
  });

  it("parses all 17 heats in file order", () => {
    expect([...new Set(rows.map((r) => r.heat))]).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
    ]);
  });

  it("extracts distance from the event header", () => {
    expect(
      [...new Set(rows.map((r) => r.distanceM))].sort(
        (a, b) => Number(a) - Number(b),
      ),
    ).toEqual([25, 50, 100]);
    expect(rows.find((r) => r.heat === 1)?.distanceM).toBe(25);
    expect(rows.find((r) => r.heat === 13)?.distanceM).toBe(100);
  });

  it("flags names that filled the 30-char column (§2 Finding 1)", () => {
    const truncated = rows.filter((r) => r.truncated);
    expect(truncated).toHaveLength(5);
    // The parsed number is a fragment, not the athlete number — "(90" here
    // is really athlete 90108 (§2 Finding 5). It must never be trusted.
    expect(truncated.map((r) => r.athleteNo)).toEqual([
      90, 9013, 9014, 9, 90175,
    ]);
  });

  it("handles swimmers with no athlete number at all", () => {
    const noNumber = rows.filter((r) => !r.noShow && r.athleteNo === null);
    expect(noNumber).toHaveLength(7);
    expect(noNumber.every((r) => r.name.length > 0)).toBe(true);
  });

  it("strips the (AFL) marker from names (§4.6)", () => {
    expect(rows.some((r) => r.name.includes("AFL"))).toBe(false);
  });

  it("marks bare NS lanes as no-result, with no name", () => {
    const ns = rows.filter((r) => r.noShow);
    expect(ns).toHaveLength(11);
    expect(ns.every((r) => r.name === "" && r.time === null)).toBe(true);
  });

  it("gives a named athlete with 0.00 a null time, not a zero time", () => {
    const dns = rows.filter((r) => !r.noShow && r.time === null);
    expect(dns).toHaveLength(9);
    expect(dns.every((r) => r.name.length > 0)).toBe(true);
  });

  it("normalises PLACE 0 to null rather than a zeroth place", () => {
    expect(rows.filter((r) => r.place === 0)).toHaveLength(0);
    expect(rows.filter((r) => r.noShow).every((r) => r.place === null)).toBe(
      true,
    );
  });

  it("uses the official TIME column and flags disagreeing backups (§4.6)", () => {
    const flagged = rows.filter((r) => r.backupsDisagree);
    expect(flagged).toHaveLength(1);
    // Source row reads 2:31.40 / 1:42.15 / 3:20.15 — TIME wins, row flagged.
    expect(flagged[0].time).toBe("02:31.40");
    expect(flagged[0].backupTimes).toEqual(["01:42.15", "03:20.15"]);
  });

  it("does not flag a row whose single backup agrees with the time", () => {
    const agreeing = rows.find(
      (r) => r.backupTimes.length === 1 && r.backupTimes[0] === r.time,
    );
    expect(agreeing).toBeDefined();
    expect(agreeing?.backupsDisagree).toBe(false);
  });

  it("marks every row under a (REVISED FROM EARLIER) marker (§4.6)", () => {
    const revised = rows.filter((r) => r.revised);
    // Heat 17 in the fixture carries the marker with no earlier copy
    // to supersede — the rows are still flagged rather than trusted.
    expect(revised).toHaveLength(6);
    expect([...new Set(revised.map((r) => r.heat))]).toEqual([17]);
  });

  it("keeps the verbatim source line for the review table", () => {
    const row = rows.find((r) => r.backupsDisagree);
    expect(row?.sourceLine).toContain("2:31.40");
    expect(row?.sourceLine).toContain("1:42.15");
    expect(row?.lineNo).toBeGreaterThan(0);
  });

  it("supersedes an earlier block when a heat is repeated", () => {
    const doubled = `
Event #1   Heat 1    Race 1      Open 50 SC Meter Freestyle    (Start: 17:00:00)

LANE  PLACE  NAME                                TIME        A         B         C

   1      1  Early Swimmer (1001)               30.00    30.00

(REVISED FROM EARLIER - USE WITH CAUTION)
Event #1   Heat 1    Race 1      Open 50 SC Meter Freestyle    (Start: 17:00:00)

LANE  PLACE  NAME                                TIME        A         B         C

   1      1  Later Swimmer (1002)               31.00    31.00
`;
    const parsed = parseSwimResults(doubled);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].athleteNo).toBe(1002);
    expect(parsed[0].revised).toBe(true);
  });

  it("returns nothing for a file with no result blocks", () => {
    expect(parseSwimResults("Meet Program was updated  14 Mar 2026")).toEqual(
      [],
    );
    expect(parseSwimResults("")).toEqual([]);
  });
});
