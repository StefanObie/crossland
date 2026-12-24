import { describe, expect, it } from "vitest";

import { parseEntryRows, resolveColumns } from "./entry-row";

describe("resolveColumns", () => {
  it("resolves columns regardless of order", () => {
    const headers = [
      "Age Category",
      "Athlete name",
      "Athlete No",
      "Run Heat",
      "Swim Heat",
      "Swim Lane",
    ];
    expect(resolveColumns(headers)).toEqual({
      ageCategoryLabel: "Age Category",
      fullName: "Athlete name",
      athleteNo: "Athlete No",
      runHeat: "Run Heat",
      swimHeat: "Swim Heat",
      swimLane: "Swim Lane",
    });
  });

  it("is case-insensitive on header names", () => {
    const headers = [
      "age category",
      "ATHLETE NAME",
      "athlete no",
      "run heat",
      "swim heat",
      "swim lane",
    ];
    expect(resolveColumns(headers)).not.toBeNull();
  });

  it.each(["Age Group", "AgeGroup"])(
    'reads the age category from an older "%s" column',
    (header) => {
      const headers = [
        header,
        "Athlete name",
        "Athlete No",
        "Run Heat",
        "Swim Heat",
        "Swim Lane",
      ];
      expect(resolveColumns(headers)?.ageCategoryLabel).toBe(header);
    },
  );

  it("returns null when a required column is missing", () => {
    const headers = [
      "Athlete name",
      "Athlete No",
      "Run Heat",
      "Swim Heat",
      "Swim Lane",
    ];
    expect(resolveColumns(headers)).toBeNull();
  });
});

describe("parseEntryRows", () => {
  const columns = {
    athleteNo: "Athlete No",
    fullName: "Athlete name",
    ageCategoryLabel: "Age Category",
    runHeat: "Run Heat",
    swimHeat: "Swim Heat",
    swimLane: "Swim Lane",
  };

  it("parses valid rows in the shape of the entry export", () => {
    const rows = [
      {
        "Age Category": "U/09 GIRLS",
        "Athlete name": "Ada Fictional",
        "Athlete No": "90106",
        "Run Heat": "1",
        "Swim Heat": "4",
        "Swim Lane": "6",
      },
      {
        "Age Category": "MASTERS 60+ WOMEN",
        "Athlete name": "Bea Invented (AFL)",
        "Athlete No": "90101",
        "Run Heat": "1",
        "Swim Heat": "2",
        "Swim Lane": "6",
      },
    ];

    const { parsed, errors } = parseEntryRows(rows, columns);

    expect(errors).toEqual([]);
    expect(parsed).toEqual([
      {
        row: {
          athleteNo: 90106,
          fullName: "Ada Fictional",
          ageCategoryLabel: "U/09 GIRLS",
          runHeat: 1,
          swimHeat: 4,
          swimLane: 6,
        },
        firstName: "Ada",
        lastName: "Fictional",
        ageCategoryCode: "U09",
        gender: "F",
      },
      {
        row: {
          athleteNo: 90101,
          fullName: "Bea Invented (AFL)",
          ageCategoryLabel: "MASTERS 60+ WOMEN",
          runHeat: 1,
          swimHeat: 2,
          swimLane: 6,
        },
        firstName: "Bea Invented",
        lastName: "(AFL)",
        ageCategoryCode: "M60",
        gender: "F",
      },
    ]);
  });

  it("silently skips fully blank rows", () => {
    const rows = [
      {
        "Age Category": "",
        "Athlete name": "",
        "Athlete No": "",
        "Run Heat": "",
        "Swim Heat": "",
        "Swim Lane": "",
      },
    ];
    const { parsed, errors } = parseEntryRows(rows, columns);
    expect(parsed).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("flags an invalid athlete number", () => {
    const rows = [
      {
        "Age Category": "U/09 GIRLS",
        "Athlete name": "Ada Fictional",
        "Athlete No": "N/A",
        "Run Heat": "1",
        "Swim Heat": "4",
        "Swim Lane": "6",
      },
    ];
    const { parsed, errors } = parseEntryRows(rows, columns);
    expect(parsed).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0].reason).toMatch(/invalid athlete number/);
    expect(errors[0].rowNumber).toBe(2);
  });

  it("flags a missing athlete name", () => {
    const rows = [
      {
        "Age Category": "U/09 GIRLS",
        "Athlete name": "",
        "Athlete No": "90106",
        "Run Heat": "1",
        "Swim Heat": "4",
        "Swim Lane": "6",
      },
    ];
    const { errors } = parseEntryRows(rows, columns);
    expect(errors[0].reason).toMatch(/missing athlete name/);
  });

  it("keeps a name of one word, without a last name", () => {
    const rows = [
      {
        "Age Category": "U/09 GIRLS",
        "Athlete name": "Ada",
        "Athlete No": "90106",
        "Run Heat": "1",
        "Swim Heat": "4",
        "Swim Lane": "6",
      },
    ];
    const { parsed, errors } = parseEntryRows(rows, columns);
    expect(errors).toEqual([]);
    expect(parsed[0]).toMatchObject({ firstName: "Ada", lastName: "" });
  });

  it("flags an unrecognised age category instead of guessing", () => {
    const rows = [
      {
        "Age Category": "OPEN",
        "Athlete name": "Ada Fictional",
        "Athlete No": "90106",
        "Run Heat": "1",
        "Swim Heat": "4",
        "Swim Lane": "6",
      },
    ];
    const { parsed, errors } = parseEntryRows(rows, columns);
    expect(parsed).toEqual([]);
    expect(errors[0].reason).toMatch(/unrecognised age category/);
  });

  it("flags invalid heat/lane values", () => {
    const rows = [
      {
        "Age Category": "U/09 GIRLS",
        "Athlete name": "Ada Fictional",
        "Athlete No": "90106",
        "Run Heat": "one",
        "Swim Heat": "4",
        "Swim Lane": "6",
      },
    ];
    const { errors } = parseEntryRows(rows, columns);
    expect(errors[0].reason).toMatch(/invalid heat\/lane values/);
  });

  it("numbers row errors accounting for the header row", () => {
    const rows = [
      {
        "Age Category": "U/09 GIRLS",
        "Athlete name": "Ada Fictional",
        "Athlete No": "90106",
        "Run Heat": "1",
        "Swim Heat": "4",
        "Swim Lane": "6",
      },
      {
        "Age Category": "OPEN",
        "Athlete name": "Bad Row",
        "Athlete No": "1",
        "Run Heat": "1",
        "Swim Heat": "1",
        "Swim Lane": "1",
      },
    ];
    const { errors } = parseEntryRows(rows, columns);
    expect(errors[0].rowNumber).toBe(3);
  });
});
