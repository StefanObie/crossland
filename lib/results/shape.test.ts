import { describe, expect, it } from "vitest";

import {
  filterGroups,
  shapeResults,
  type ResultsAthleteRow,
  type ResultsPointsRow,
} from "./shape";

const boysU15: ResultsPointsRow = {
  gender: "M",
  age_category_code: "U15",
  age_category_label: "Under 15",
  sort_order: 5,
  run_base_time: "02:47.00",
  run_points_per_second: 2,
  swim_distance_m: 100,
  swim_base_time: "01:13.00",
  swim_points_per_second: 5,
  short_course_seconds_per_turn: 0.8,
};
const girlsU15: ResultsPointsRow = {
  ...boysU15,
  gender: "F",
  run_base_time: "02:53.00",
  swim_base_time: "01:15.00",
};
const boysU11: ResultsPointsRow = {
  ...boysU15,
  age_category_code: "U11",
  age_category_label: "Under 11",
  sort_order: 3,
};
const table = [boysU15, girlsU15, boysU11];

function athlete(
  full_name: string,
  run_time: string | null,
  swim_time: string | null,
  over: Partial<ResultsAthleteRow> = {},
): ResultsAthleteRow {
  return {
    full_name,
    gender: "M",
    age_category_code: "U15",
    run_time,
    swim_time,
    ...over,
  };
}

describe("shapeResults — grouping and ranking", () => {
  it("ranks athletes by total points within their age category and gender", () => {
    const groups = shapeResults(
      [
        athlete("Slow", "02:48.00", "01:14.00"),
        athlete("Fast", "02:40.00", "01:10.00"),
        athlete("Girl", "02:50.00", "01:10.00", { gender: "F" }),
      ],
      table,
      50,
    );

    const boys = groups.find((g) => g.title === "Boys/Men · Under 15");
    expect(boys?.ranked.map((a) => [a.rank, a.full_name])).toEqual([
      [1, "Fast"],
      [2, "Slow"],
    ]);
    const girls = groups.find((g) => g.title === "Girls/Ladies · Under 15");
    expect(girls?.ranked.map((a) => a.full_name)).toEqual(["Girl"]);
  });

  it("shows each athlete's run points, swim points and total", () => {
    const [group] = shapeResults(
      [athlete("A", "02:45.00", "01:13.00")],
      table,
      50,
    );
    expect(group.ranked[0]).toMatchObject({
      run_time: "02:45.00",
      swim_time: "01:13.00",
      run_points: 1004,
      swim_points: 1000,
      total_points: 2004,
    });
  });

  it("orders groups girls first, then by the PDF's age category order", () => {
    const groups = shapeResults(
      [
        athlete("B15", "02:45.00", "01:13.00"),
        athlete("B11", "02:45.00", "01:13.00", { age_category_code: "U11" }),
        athlete("G15", "02:45.00", "01:13.00", { gender: "F" }),
      ],
      table,
      50,
    );
    expect(groups.map((g) => g.title)).toEqual([
      "Girls/Ladies · Under 15",
      "Boys/Men · Under 11",
      "Boys/Men · Under 15",
    ]);
  });
});

describe("shapeResults — ties", () => {
  it("shares a rank on equal points and orders the tie by name", () => {
    const [group] = shapeResults(
      [
        athlete("Cara", "02:47.00", "01:13.00"),
        athlete("Ann", "02:45.00", "01:16.00"), // 1004 + 985 = 1989
        athlete("Bea", "02:47.00", "01:13.00"),
        athlete("Dot", "02:47.50", "01:13.00"),
      ],
      table,
      50,
    );
    expect(group.ranked.map((a) => [a.rank, a.full_name])).toEqual([
      [1, "Bea"],
      [1, "Cara"],
      [3, "Dot"],
      [4, "Ann"],
    ]);
  });
});

describe("shapeResults — who is shown and ranked", () => {
  it("lists an athlete with one time unranked, below the ranked", () => {
    const [group] = shapeResults(
      [
        athlete("Runner", "02:45.00", null),
        athlete("Swimmer", null, "01:13.00"),
        athlete("Both", "02:47.00", "01:13.00"),
      ],
      table,
      50,
    );
    expect(group.ranked.map((a) => a.full_name)).toEqual(["Both"]);
    expect(group.unranked.map((a) => a.full_name)).toEqual([
      "Runner",
      "Swimmer",
    ]);
    expect(group.unranked[0]).toMatchObject({
      rank: null,
      run_points: 1004,
      swim_points: null,
      total_points: 1004,
    });
  });

  it("gives athletes with one time a provisional rank by the points they have", () => {
    const [group] = shapeResults(
      [
        athlete("Ann", null, "01:14.00"),
        athlete("Both", "02:47.00", "01:13.00"),
        athlete("Zed", "02:40.00", null),
        athlete("Mia", "02:46.00", null),
      ],
      table,
      50,
    );
    expect(
      group.unranked.map((a) => [a.provisional_rank, a.full_name, a.rank]),
    ).toEqual([
      [1, "Zed", null],
      [2, "Mia", null],
      [3, "Ann", null],
    ]);
    expect(group.ranked[0].provisional_rank).toBeNull();
  });

  it("shares a provisional rank on equal points and orders the tie by name", () => {
    const [group] = shapeResults(
      [
        athlete("Swimmer", null, "01:13.00"),
        athlete("Runner", "02:47.00", null),
        athlete("Fast", "02:40.00", null),
        athlete("Slow", null, "01:20.00"),
      ],
      table,
      50,
    );
    expect(
      group.unranked.map((a) => [a.provisional_rank, a.full_name]),
    ).toEqual([
      [1, "Fast"],
      [2, "Runner"],
      [2, "Swimmer"],
      [4, "Slow"],
    ]);
  });

  it("leaves out an athlete with neither time", () => {
    const groups = shapeResults([athlete("No show", null, null)], table, 50);
    expect(groups).toEqual([]);
  });
});

describe("shapeResults — Unclassified", () => {
  it("shows an athlete the points table has no row for, with no points", () => {
    const groups = shapeResults(
      [
        athlete("Stray", "02:45.00", "01:13.00", { age_category_code: "M80" }),
        athlete("Normal", "02:45.00", "01:13.00"),
      ],
      table,
      50,
    );
    expect(groups.map((g) => g.title)).toEqual([
      "Boys/Men · Under 15",
      "Unclassified",
    ]);
    const unclassified = groups[1];
    expect(unclassified).toMatchObject({
      gender: "M",
      age_category_code: null,
      age_category_label: null,
    });
    expect(unclassified.ranked).toEqual([]);
    expect(unclassified.unranked).toEqual([
      {
        rank: null,
        provisional_rank: null,
        full_name: "Stray",
        run_time: "02:45.00",
        swim_time: "01:13.00",
        run_points: null,
        swim_points: null,
        bonus_points: null,
        total_points: null,
      },
    ]);
  });

  it("leaves out an unclassified athlete with no times", () => {
    const groups = shapeResults(
      [athlete("Ghost", null, null, { age_category_code: "M80" })],
      table,
      50,
    );
    expect(groups).toEqual([]);
  });
});

describe("shapeResults — age bonus", () => {
  it("adds the bonus once to the total and shows it as its own value", () => {
    const [group] = shapeResults(
      [athlete("A", "02:45.00", "01:13.00", { bonus_points: 30 })],
      table,
      50,
    );
    expect(group.ranked[0]).toMatchObject({
      run_points: 1004,
      swim_points: 1000,
      bonus_points: 30,
      total_points: 2034,
    });
  });

  it("shows a bonus of 0 for an athlete with both times and no bonus", () => {
    const [group] = shapeResults(
      [athlete("A", "02:45.00", "01:13.00", { bonus_points: 0 })],
      table,
      50,
    );
    expect(group.ranked[0]).toMatchObject({
      bonus_points: 0,
      total_points: 2004,
    });
  });

  it("can change the order and ranks within a group", () => {
    const [group] = shapeResults(
      [
        athlete("Faster", "02:45.00", "01:13.00", { bonus_points: 0 }), // 2004
        athlete("Older", "02:47.00", "01:13.00", { bonus_points: 10 }), // 2010
        athlete("Level", "02:47.00", "01:13.00", { bonus_points: 4 }), // 2004
      ],
      table,
      50,
    );
    expect(group.ranked.map((a) => [a.rank, a.full_name])).toEqual([
      [1, "Older"],
      [2, "Faster"],
      [2, "Level"],
    ]);
  });

  it("leaves an athlete with one time without a bonus", () => {
    const [group] = shapeResults(
      [
        athlete("Runner", "02:45.00", null, { bonus_points: 30 }),
        athlete("Swimmer", null, "01:13.00", { bonus_points: 30 }),
      ],
      table,
      50,
    );
    expect(group.unranked[0]).toMatchObject({
      full_name: "Runner",
      run_points: 1004,
      bonus_points: null,
      total_points: 1004,
    });
    expect(group.unranked[1]).toMatchObject({
      full_name: "Swimmer",
      swim_points: 1000,
      bonus_points: null,
      total_points: 1000,
    });
  });

  it("gives an Unclassified athlete no bonus and no total", () => {
    const groups = shapeResults(
      [
        athlete("Stray", "02:45.00", "01:13.00", {
          age_category_code: "M80",
          bonus_points: 30,
        }),
      ],
      table,
      50,
    );
    expect(groups[0].unranked[0]).toMatchObject({
      bonus_points: null,
      total_points: null,
    });
  });

  it("keeps Provisional ranks by the points so far, whatever the bonus", () => {
    const [group] = shapeResults(
      [
        athlete("Fast", "02:45.00", null, { bonus_points: 0 }),
        athlete("Older", "02:47.00", null, { bonus_points: 100 }),
      ],
      table,
      50,
    );
    expect(
      group.unranked.map((a) => [a.provisional_rank, a.full_name]),
    ).toEqual([
      [1, "Fast"],
      [2, "Older"],
    ]);
  });
});

describe("shapeResults — gender and age category on groups", () => {
  it("carries the gender and age category code and label", () => {
    const [group] = shapeResults(
      [athlete("A", "02:45.00", "01:13.00")],
      table,
      50,
    );
    expect(group).toMatchObject({
      gender: "M",
      age_category_code: "U15",
      age_category_label: "Under 15",
    });
  });

  it("splits Unclassified by the athlete's gender, each ending its side", () => {
    const groups = shapeResults(
      [
        athlete("BoyStray", "02:45.00", "01:13.00", {
          age_category_code: "M80",
        }),
        athlete("GirlStray", "02:45.00", "01:13.00", {
          age_category_code: "M80",
          gender: "F",
        }),
        athlete("Boy", "02:45.00", "01:13.00"),
        athlete("Girl", "02:45.00", "01:13.00", { gender: "F" }),
      ],
      table,
      50,
    );
    expect(groups.map((g) => [g.gender, g.title])).toEqual([
      ["F", "Girls/Ladies · Under 15"],
      ["F", "Unclassified"],
      ["M", "Boys/Men · Under 15"],
      ["M", "Unclassified"],
    ]);
  });
});

describe("filterGroups", () => {
  const groups = shapeResults(
    [
      athlete("B15", "02:45.00", "01:13.00"),
      athlete("B11", "02:45.00", "01:13.00", { age_category_code: "U11" }),
      athlete("BStray", "02:45.00", "01:13.00", { age_category_code: "M80" }),
      athlete("G15", "02:45.00", "01:13.00", { gender: "F" }),
    ],
    table,
    50,
  );

  it("keeps a gender's groups, including its Unclassified", () => {
    expect(filterGroups(groups, { gender: "M" }).map((g) => g.title)).toEqual([
      "Boys/Men · Under 11",
      "Boys/Men · Under 15",
      "Unclassified",
    ]);
    expect(filterGroups(groups, { gender: "F" }).map((g) => g.title)).toEqual([
      "Girls/Ladies · Under 15",
    ]);
  });

  it("keeps one age category", () => {
    const only = filterGroups(groups, { gender: "M", ageCategory: "U11" });
    expect(only.map((g) => g.age_category_code)).toEqual(["U11"]);
  });

  it("leaves ranks unchanged", () => {
    const all = shapeResults(
      [
        athlete("Slow", "02:48.00", "01:14.00"),
        athlete("Fast", "02:40.00", "01:10.00"),
      ],
      table,
      50,
    );
    const [filtered] = filterGroups(all, { gender: "M", ageCategory: "U15" });
    expect(filtered.ranked).toEqual(all[0].ranked);
  });
});
