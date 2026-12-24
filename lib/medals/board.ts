import type { PoolLength } from "@/lib/results/points";
import {
  groupTitle,
  shapeResults,
  type ShapedAthlete,
  type Gender,
  type ResultsAthleteRow,
  type ResultsPointsRow,
} from "@/lib/results/shape";

/** Gold, Silver and Bronze. */
export type MedalPlace = 1 | 2 | 3;

/** An athlete's published times, with the athlete number Officials see. */
export interface MedalAthleteRow extends ResultsAthleteRow {
  athlete_no: number;
  /** In an age category with a bonus, and no birth year to calculate it from. */
  missing_age: boolean;
  /** The run heat on their Start list entry is Closed. */
  roster_heat_closed: boolean;
}

export interface PodiumAthlete {
  medal_place: MedalPlace;
  athlete_no: number;
  full_name: string;
  total_points: number;
}

/** An athlete with no age, so no age bonus is counted for them. */
export type MissingAgeAthlete = Pick<PodiumAthlete, "athlete_no" | "full_name">;

/** One athlete's Medal place, as saved when the medals were presented. */
export interface SavedMedal {
  athlete_no: number;
  medal_place: MedalPlace;
}

/** A group's Medals presented mark. */
export interface MedalPresentation {
  gender: Gender;
  age_category_code: string;
  podium: SavedMedal[];
  presented_at: string;
}

export type PresentationState =
  | { state: "not-presented" }
  | { state: "presented" | "changed"; presented_at: string };

export interface MedalGroup {
  title: string;
  gender: Gender;
  age_category_code: string;
  podium: PodiumAthlete[];
  /** Athletes entered in the group still missing a time, without the no-shows. */
  missing: number;
  /** Athletes entered in the group whose bonus can't be calculated. */
  athletes_missing_age: MissingAgeAthlete[];
  /** "changed" when the podium is no longer the one presented. */
  presentation: PresentationState;
}

/**
 * Whether an Official should still wait for a time. Someone with neither time
 * may still race until their roster heat is Closed. After that they didn't
 * show up or have no time that counts, so nobody waits for them.
 */
function isStillMissingTime(a: MedalAthleteRow): boolean {
  if (a.run_time === null && a.swim_time === null) return !a.roster_heat_closed;
  return a.run_time === null || a.swim_time === null;
}

const medalKey = (m: SavedMedal) => `${m.athlete_no}:${m.medal_place}`;

const groupKey = (g: { gender: Gender; age_category_code: string }) =>
  `${g.gender}/${g.age_category_code}`;

/** The same athletes in the same Medal places, in any order. */
function samePodium(a: SavedMedal[], b: SavedMedal[]): boolean {
  const keys = new Set(a.map(medalKey));
  return a.length === b.length && b.every((m) => keys.has(medalKey(m)));
}

/**
 * Medal places for a group's ranked athletes. Ties don't skip places: ranks
 * 1, 2, 2, 4 are places 1, 2, 2, 3, so all three medals are always given.
 */
function medalPlaces(ranked: ShapedAthlete[]): PodiumAthlete[] {
  const podium: PodiumAthlete[] = [];
  let place = 0;
  ranked.forEach((a, i) => {
    if (i === 0 || a.rank !== ranked[i - 1].rank) place++;
    if (place > 3) return;
    podium.push({
      medal_place: place as MedalPlace,
      // Ranked athletes have both times, so points; Officials' rows always
      // carry the athlete number.
      athlete_no: a.athlete_no!,
      full_name: a.full_name,
      total_points: a.total_points!,
    });
  });
  return podium;
}

function presentationState(
  saved: MedalPresentation | undefined,
  podium: PodiumAthlete[],
): PresentationState {
  if (!saved) return { state: "not-presented" };
  return {
    state: samePodium(saved.podium, podium) ? "presented" : "changed",
    presented_at: saved.presented_at,
  };
}

/**
 * Each group's podium, in the results page's group order, with how many of
 * its athletes still miss a time and whether its medals are presented. The
 * groups and points come from shapeResults, so the podium can't disagree with
 * the results page. A missing age only warns: the athlete keeps their Medal
 * place. Unclassified athletes get no medals, so their groups are left out. A
 * presented group that no longer has any results stays on the board, at the
 * end, so its changed podium can be seen and its mark cleared.
 */
export function medalBoard(
  athletes: MedalAthleteRow[],
  pointsTable: ResultsPointsRow[],
  poolLength: PoolLength,
  presentations: MedalPresentation[],
): MedalGroup[] {
  const missing = new Map<string, number>();
  const missingAges = new Map<string, MissingAgeAthlete[]>();
  for (const a of athletes) {
    const key = groupKey(a);
    if (a.missing_age) {
      missingAges.set(key, [
        ...(missingAges.get(key) ?? []),
        { athlete_no: a.athlete_no, full_name: a.full_name },
      ]);
    }
    if (isStillMissingTime(a)) {
      missing.set(key, (missing.get(key) ?? 0) + 1);
    }
  }
  const saved = new Map(presentations.map((p) => [groupKey(p), p]));

  const board = shapeResults(athletes, pointsTable, poolLength).flatMap(
    (group): MedalGroup[] => {
      const { age_category_code } = group;
      if (age_category_code === null) return [];
      const key = groupKey({ gender: group.gender, age_category_code });
      const podium = medalPlaces(group.ranked);
      return [
        {
          title: group.title,
          gender: group.gender,
          age_category_code,
          podium,
          missing: missing.get(key) ?? 0,
          athletes_missing_age: missingAges.get(key) ?? [],
          presentation: presentationState(saved.get(key), podium),
        },
      ];
    },
  );

  const shown = new Set(board.map(groupKey));
  const orphans = presentations
    .filter((p) => !shown.has(groupKey(p)))
    .map((p): MedalGroup => {
      const row = pointsTable.find((r) => groupKey(r) === groupKey(p));
      return {
        title: groupTitle(
          p.gender,
          row?.age_category_label ?? p.age_category_code,
        ),
        gender: p.gender,
        age_category_code: p.age_category_code,
        podium: [],
        missing: missing.get(groupKey(p)) ?? 0,
        athletes_missing_age: missingAges.get(groupKey(p)) ?? [],
        presentation: presentationState(p, []),
      };
    });

  return [...board, ...orphans];
}
