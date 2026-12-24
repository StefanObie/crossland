import { describe, expect, it } from "vitest";

import { splitFullName, tidySpaces } from "./full-name";

// The same cases as supabase/tests/database/split_full_name.test.sql. Add a
// new one to both.
const CASES: [fullName: string, firstName: string, lastName: string][] = [
  // Two words
  ["Ada Fictional", "Ada", "Fictional"],
  // A last name with a known prefix
  ["Ada van der Fictional", "Ada", "van der Fictional"],
  // Anything else with three or more words
  ["Ada Mae Fictional", "Ada Mae", "Fictional"],
  ["Ada Mae Bea Fictional", "Ada Mae Bea", "Fictional"],
  // One word
  ["Ada", "Ada", ""],
  // Every known prefix
  ["Ada Mae van Fictional", "Ada Mae", "van Fictional"],
  ["Ada Mae von Fictional", "Ada Mae", "von Fictional"],
  ["Ada Mae de Fictional", "Ada Mae", "de Fictional"],
  ["Ada Mae du Fictional", "Ada Mae", "du Fictional"],
  ["Ada Mae da Fictional", "Ada Mae", "da Fictional"],
  ["Ada Mae dos Fictional", "Ada Mae", "dos Fictional"],
  ["Ada Mae le Fictional", "Ada Mae", "le Fictional"],
  ["Ada Mae la Fictional", "Ada Mae", "la Fictional"],
  ["Ada Mae janse Fictional", "Ada Mae", "janse Fictional"],
  ["Ada Mae jansen Fictional", "Ada Mae", "jansen Fictional"],
  // The first prefix counts, in any mix of capitals, which stay
  ["Ada Janse van Fictional", "Ada", "Janse van Fictional"],
  ["ADA MAE VAN DER FICTIONAL", "ADA MAE", "VAN DER FICTIONAL"],
  ["ada Mae vAn fictional", "ada Mae", "vAn fictional"],
  // A prefix only counts as a whole word, after the first word
  ["Van Mae Fictional", "Van Mae", "Fictional"],
  ["La Fictional", "La", "Fictional"],
  ["Ada Vanessa Fictional", "Ada Vanessa", "Fictional"],
  ["Ada Mae van", "Ada Mae", "van"],
  // Extra spaces go, a non-breaking one from a spreadsheet included
  ["  Ada   Mae \t Fictional ", "Ada Mae", "Fictional"],
  ["Ada\u00a0van\u00a0 der Fictional\u00a0", "Ada", "van der Fictional"],
  ["   ", "", ""],
];

describe("splitFullName", () => {
  it.each(CASES)('splits "%s"', (fullName, firstName, lastName) => {
    expect(splitFullName(fullName)).toEqual({ firstName, lastName });
  });
});

describe("tidySpaces", () => {
  it("leaves one space between words and none around them", () => {
    expect(tidySpaces(" \u00a0van  der\tFictional ")).toBe("van der Fictional");
  });

  it("leaves nothing of a name that is only spaces", () => {
    expect(tidySpaces(" \u00a0 ")).toBe("");
  });
});
