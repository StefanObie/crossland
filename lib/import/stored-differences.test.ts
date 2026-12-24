import { describe, expect, it } from "vitest";

import type { ParsedEntryRow } from "./entry-row";
import { splitFullName } from "./full-name";
import { storedDifferences } from "./stored-differences";

function row(
  athleteNo: number,
  fullName: string,
  gender: "M" | "F",
): ParsedEntryRow {
  return {
    row: {
      athleteNo,
      fullName,
      ageCategoryLabel: gender === "F" ? "U/13 GIRLS" : "U/13 BOYS",
      runHeat: 1,
      swimHeat: 1,
      swimLane: 1,
    },
    ...splitFullName(fullName),
    ageCategoryCode: "U13",
    gender,
  };
}

const ada = {
  athleteNo: 90001,
  fullName: "Ada Fictional",
  gender: "F",
} as const;
const bruno = {
  athleteNo: 90002,
  fullName: "Bruno Pretend",
  gender: "M",
} as const;

describe("storedDifferences", () => {
  it("says where the file has another name", () => {
    expect(
      storedDifferences([row(90001, "Ada Fictionel", "F")], [ada, bruno]),
    ).toEqual(["90001: the file says Ada Fictionel, stored as Ada Fictional"]);
  });

  it("says where the file has another gender", () => {
    expect(
      storedDifferences(
        [row(90001, "Ada Fictional", "M"), row(90002, "Bruno Pretend", "F")],
        [ada, bruno],
      ),
    ).toEqual([
      "90001: the file says male, stored as female",
      "90002: the file says female, stored as male",
    ]);
  });

  it("lists the name and the gender apart when both differ", () => {
    expect(
      storedDifferences([row(90001, "Aidan Fictional", "M")], [ada]),
    ).toEqual([
      "90001: the file says Aidan Fictional, stored as Ada Fictional",
      "90001: the file says male, stored as female",
    ]);
  });

  it("lists nothing when the file and the stored athletes agree", () => {
    expect(
      storedDifferences(
        [row(90001, "Ada Fictional", "F"), row(90002, "Bruno Pretend", "M")],
        [ada, bruno],
      ),
    ).toEqual([]);
  });

  it.each([
    "ADA FICTIONAL",
    "ada fictional",
    " Ada  Fictional ",
    "Ada\u00a0Fictional",
    "AdaFictional",
  ])(
    'doesn\'t count "%s", which differs only in capitals or spaces',
    (name) => {
      expect(storedDifferences([row(90001, name, "F")], [ada])).toEqual([]);
    },
  );

  it("lists nothing for an athlete who isn't stored", () => {
    expect(
      storedDifferences([row(90003, "Cora Madeup", "F")], [ada, bruno]),
    ).toEqual([]);
  });
});
