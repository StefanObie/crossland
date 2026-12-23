import { computePoints, type PointsRow, type PoolLength } from "./points";

export type Gender = "M" | "F";

/** An athlete's published times, as league_results returns them. */
export interface ResultsAthleteRow {
  /** Only for Officials: the public results never return it. */
  athlete_no?: number;
  full_name: string;
  gender: Gender;
  age_category_code: string;
  run_time: string | null;
  swim_time: string | null;
  /** The age bonus the database calculated. Absent counts as 0. */
  bonus_points?: number | null;
}

/** A row of the points table that applies to the League. */
export interface ResultsPointsRow extends PointsRow {
  gender: Gender;
  age_category_code: string;
  age_category_label: string;
  sort_order: number;
}

export interface ShapedAthlete {
  /** Shared ranks (1, 2, 2, 4). Null when the athlete is not ranked. */
  rank: number | null;
  /**
   * An athlete with one time, ranked among the others with one time by the
   * points they have (*1, *2, …). Null for a ranked or Unclassified athlete.
   */
  provisional_rank: number | null;
  athlete_no?: number;
  full_name: string;
  run_time: string | null;
  swim_time: string | null;
  run_points: number | null;
  swim_points: number | null;
  /**
   * The age bonus, which is part of total_points. Null unless the athlete has
   * both times and the points table can score them.
   */
  bonus_points: number | null;
  total_points: number | null;
}

export interface ResultsGroup {
  title: string;
  gender: Gender;
  /** Null for an Unclassified group. */
  age_category_code: string | null;
  age_category_label: string | null;
  /** Athletes with both times, best first. */
  ranked: ShapedAthlete[];
  /**
   * Athletes with one time, provisionally ranked by the points they have,
   * then those the points table can't score, by name.
   */
  unranked: ShapedAthlete[];
}

const GENDER_TITLE: Record<Gender, string> = {
  F: "Girls/Ladies",
  M: "Boys/Men",
};

/** A classified group's title, e.g. "Boys/Men · Under 15". */
export const groupTitle = (gender: Gender, ageCategoryLabel: string) =>
  `${GENDER_TITLE[gender]} · ${ageCategoryLabel}`;

// Points are multiples of 0.02, so this only hides floating-point noise.
const tieKey = (points: number) => Math.round(points * 1e6);

const byName = (a: ShapedAthlete, b: ShapedAthlete) =>
  a.full_name.localeCompare(b.full_name);

/** Best total first, and a tie by name. */
const byPoints = (a: ShapedAthlete, b: ShapedAthlete) =>
  tieKey(b.total_points ?? 0) - tieKey(a.total_points ?? 0) || byName(a, b);

/** Shared ranks (1, 2, 2, 4) for athletes already in points order. */
function sharedRanks(athletes: ShapedAthlete[]): number[] {
  const ranks: number[] = [];
  athletes.forEach((a, i) => {
    const previous = athletes[i - 1];
    ranks.push(
      previous &&
        tieKey(previous.total_points ?? 0) === tieKey(a.total_points ?? 0)
        ? ranks[i - 1]
        : i + 1,
    );
  });
  return ranks;
}

/**
 * Groups published results by age category and gender and ranks each group by
 * points. An athlete with neither time did not show up and is left out. An
 * athlete with one time is shown but not ranked, since one component is not
 * comparable with a full total. An athlete the points table has no row for is
 * shown in an Unclassified group, with times and no points. Swim points are
 * scored for the League's Pool length. The age bonus is added once to the
 * total of an athlete with both times, and never to run or swim points.
 */
export function shapeResults(
  athletes: ResultsAthleteRow[],
  pointsTable: ResultsPointsRow[],
  poolLength: PoolLength,
): ResultsGroup[] {
  const rows = new Map(
    pointsTable.map((row) => [`${row.gender}/${row.age_category_code}`, row]),
  );

  const grouped = new Map<
    string,
    {
      title: string;
      gender: Gender;
      age_category_code: string | null;
      age_category_label: string | null;
      order: [number, number];
      all: ShapedAthlete[];
    }
  >();
  for (const a of athletes) {
    // Someone with neither time did not show up.
    if (a.run_time === null && a.swim_time === null) continue;

    const row = rows.get(`${a.gender}/${a.age_category_code}`);
    const points = row
      ? computePoints(a.run_time, a.swim_time, row, poolLength)
      : { run: null, swim: null, total: null };
    const bonus =
      row && a.run_time !== null && a.swim_time !== null
        ? (a.bonus_points ?? 0)
        : null;
    const key = row
      ? `${row.gender}/${row.age_category_code}`
      : `unclassified/${a.gender}`;
    const group = grouped.get(key) ?? {
      title: row
        ? groupTitle(row.gender, row.age_category_label)
        : "Unclassified",
      gender: a.gender,
      age_category_code: row ? row.age_category_code : null,
      age_category_label: row ? row.age_category_label : null,
      // Girls first, then the PDF's age category order; each gender ends with
      // its own Unclassified group.
      order: [a.gender === "F" ? 0 : 1, row ? row.sort_order : Infinity],
      all: [],
    };
    group.all.push({
      rank: null,
      provisional_rank: null,
      athlete_no: a.athlete_no,
      full_name: a.full_name,
      run_time: a.run_time,
      swim_time: a.swim_time,
      run_points: points.run,
      swim_points: points.swim,
      bonus_points: bonus,
      total_points: points.total === null ? null : points.total + (bonus ?? 0),
    });
    grouped.set(key, group);
  }

  return [...grouped.values()]
    .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1])
    .map(({ all, title, gender, age_category_code, age_category_label }) => {
      const ranked = all
        .filter(
          (a) =>
            a.total_points !== null &&
            a.run_time !== null &&
            a.swim_time !== null,
        )
        .sort(byPoints);
      sharedRanks(ranked).forEach((rank, i) => {
        ranked[i].rank = rank;
      });
      const unranked = all.filter((a) => !ranked.includes(a));
      const provisional = unranked
        .filter((a) => a.total_points !== null)
        .sort(byPoints);
      sharedRanks(provisional).forEach((rank, i) => {
        provisional[i].provisional_rank = rank;
      });
      const unscored = unranked
        .filter((a) => a.total_points === null)
        .sort(byName);
      return {
        title,
        gender,
        age_category_code,
        age_category_label,
        ranked,
        unranked: [...provisional, ...unscored],
      };
    });
}

/**
 * Selects the groups for one gender, and optionally one age category. Ranks are
 * computed per group, so filtering never changes them. An age category filter
 * leaves out Unclassified, which has no age category.
 */
export function filterGroups(
  groups: ResultsGroup[],
  filter: { gender: Gender; ageCategory?: string | null },
): ResultsGroup[] {
  return groups.filter(
    (g) =>
      g.gender === filter.gender &&
      (!filter.ageCategory || g.age_category_code === filter.ageCategory),
  );
}
