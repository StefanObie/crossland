import type { Gender } from "./age-category";
import type { ParsedEntryRow } from "./entry-row";
import type { StoredAthlete } from "@/lib/leagues/association-athletes";

/** Capitals and spaces don't make it another name. */
function comparableName(name: string): string {
  return name.replace(/\s+/g, "").toLowerCase();
}

function genderText(gender: Gender): string {
  return gender === "F" ? "female" : "male";
}

/**
 * Where a start list file gives another name or gender than the one stored,
 * a line for each, in the order of the file. An import never changes a stored
 * athlete (ADR 0002), so an Admin has to correct them.
 */
export function storedDifferences(
  parsed: ParsedEntryRow[],
  stored: StoredAthlete[],
): string[] {
  const byAthleteNo = new Map(stored.map((a) => [a.athleteNo, a]));
  return parsed.flatMap(({ row, gender }) => {
    const athlete = byAthleteNo.get(row.athleteNo);
    if (!athlete) return [];

    const differences: string[] = [];
    if (comparableName(row.fullName) !== comparableName(athlete.fullName)) {
      differences.push(
        `${row.athleteNo}: the file says ${row.fullName}, stored as ${athlete.fullName}`,
      );
    }
    if (gender !== athlete.gender) {
      differences.push(
        `${row.athleteNo}: the file says ${genderText(gender)}, stored as ${genderText(athlete.gender)}`,
      );
    }
    return differences;
  });
}
