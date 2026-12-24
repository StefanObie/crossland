import { describe, expect, it } from "vitest";

import {
  alreadyOnStartListMessage,
  decideLateEntry,
  otherGenderMessage,
  parseLateEntryAge,
  parseLateEntryName,
  type AssociationAthlete,
} from "./late-entry";

const athletes: AssociationAthlete[] = [
  {
    athleteNo: 90104,
    fullName: "Raced Last Week",
    gender: "F",
    latestAgeCategoryCode: "U13",
  },
  {
    athleteNo: 90102,
    fullName: "Also Raced Last Week",
    gender: "M",
    latestAgeCategoryCode: "M40",
  },
  {
    athleteNo: 1234,
    fullName: "Never Entered",
    gender: "M",
    latestAgeCategoryCode: null,
  },
];

describe("decideLateEntry", () => {
  it("is a new athlete when the Association has no such Athlete number", () => {
    expect(decideLateEntry(90001, athletes, [])).toEqual({
      kind: "new-athlete",
    });
  });

  it("is an existing athlete with their stored name and gender and latest age category", () => {
    expect(decideLateEntry(90104, athletes, [])).toEqual({
      kind: "existing-athlete",
      fullName: "Raced Last Week",
      gender: "F",
      suggestedAgeCategoryLabel: "U/13 GIRLS",
    });
  });

  it("suggests the latest age category for each athlete who has raced before", () => {
    expect(decideLateEntry(90102, athletes, [])).toMatchObject({
      suggestedAgeCategoryLabel: "MASTERS 40+ MEN",
    });
  });

  it("suggests no age category for an athlete of the Association who was never entered", () => {
    expect(decideLateEntry(1234, athletes, [])).toEqual({
      kind: "existing-athlete",
      fullName: "Never Entered",
      gender: "M",
      suggestedAgeCategoryLabel: null,
    });
  });

  it("is already on the Start list, with the heat, whether or not the Association knows the athlete", () => {
    const startList = [
      { athleteNo: 90104, runHeat: 3 },
      { athleteNo: 42, runHeat: 1 },
    ];
    expect(decideLateEntry(90104, athletes, startList)).toEqual({
      kind: "already-on-start-list",
      runHeat: 3,
    });
    expect(decideLateEntry(42, athletes, startList)).toEqual({
      kind: "already-on-start-list",
      runHeat: 1,
    });
  });
});

describe("parseLateEntryName", () => {
  it("reads a first and a last name, without extra spaces", () => {
    expect(parseLateEntryName(" Ada  Mae ", "van der  Fictional")).toEqual({
      firstName: "Ada Mae",
      lastName: "van der Fictional",
    });
  });

  it.each([
    ["Ada", ""],
    ["Ada", "   "],
    ["Ada", null],
    ["", "Fictional"],
    ["   ", "Fictional"],
    [null, "Fictional"],
    [null, null],
  ])("refuses a new athlete named %j %j", (first, last) => {
    expect(parseLateEntryName(first, last)).toEqual({
      error: "A new athlete needs a first and a last name.",
    });
  });
});

describe("parseLateEntryAge", () => {
  it("is no age for a blank field, so the Late entry still saves", () => {
    expect(parseLateEntryAge("")).toEqual({ age: null });
    expect(parseLateEntryAge("   ")).toEqual({ age: null });
    expect(parseLateEntryAge(null)).toEqual({ age: null });
  });

  it("reads a plausible age, up to and including both ends of the range", () => {
    expect(parseLateEntryAge("45")).toEqual({ age: 45 });
    expect(parseLateEntryAge(" 5 ")).toEqual({ age: 5 });
    expect(parseLateEntryAge("100")).toEqual({ age: 100 });
  });

  it.each(["4", "101", "0", "-30", "45.5", "abc"])(
    "rejects %s with a message saying what an age must be",
    (value) => {
      expect(parseLateEntryAge(value)).toEqual({
        error: "Age must be a whole number between 5 and 100.",
      });
    },
  );
});

describe("alreadyOnStartListMessage", () => {
  // The same case as supabase/tests/database/save_late_entries.test.sql.
  it("names the athlete and the heat they are entered in", () => {
    expect(alreadyOnStartListMessage(90102, 2)).toBe(
      "#90102 is already on the Start list in heat 2",
    );
  });
});

describe("otherGenderMessage", () => {
  // The same case as supabase/tests/database/save_late_entries.test.sql.
  it("names the athlete and their stored gender", () => {
    expect(otherGenderMessage("Dan Imaginary", "M")).toBe(
      "Dan Imaginary is stored as male. Choose a matching age category.",
    );
  });
});
