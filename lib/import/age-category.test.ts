import { describe, expect, it } from "vitest";

import {
  AGE_CATEGORY_LABELS,
  ageCategoryLabel,
  parseAgeCategory,
} from "./age-category";

describe("parseAgeCategory", () => {
  it.each([
    ["U/09 GIRLS", { code: "U09", gender: "F" }],
    ["U/08 BOYS", { code: "U08", gender: "M" }],
    ["U/09 BOYS", { code: "U09", gender: "M" }],
    ["U/11 GIRLS", { code: "U11", gender: "F" }],
    ["U/11 BOYS", { code: "U11", gender: "M" }],
    ["U/13 GIRLS", { code: "U13", gender: "F" }],
    ["U/13 BOYS", { code: "U13", gender: "M" }],
    ["U/15 GIRLS", { code: "U15", gender: "F" }],
    ["U/15 BOYS", { code: "U15", gender: "M" }],
    ["U/17 GIRLS", { code: "U17", gender: "F" }],
    ["U/17 BOYS", { code: "U17", gender: "M" }],
    ["U/19 BOYS", { code: "U19", gender: "M" }],
    ["JNR WOMEN", { code: "JNR", gender: "F" }],
    ["JNR MEN", { code: "JNR", gender: "M" }],
    ["MASTERS 40+ WOMEN", { code: "M40", gender: "F" }],
    ["MASTERS 40+ MEN", { code: "M40", gender: "M" }],
    ["MASTERS 50+ WOMEN", { code: "M50", gender: "F" }],
    ["MASTERS 60+ WOMEN", { code: "M60", gender: "F" }],
    ["MASTERS 60+ MEN", { code: "M60", gender: "M" }],
    ["MASTERS 70+ WOMEN", { code: "M70", gender: "F" }],
    ["MASTERS 70+ MEN", { code: "M70", gender: "M" }],
  ] as const)("parses %s", (label, expected) => {
    expect(parseAgeCategory(label)).toEqual(expected);
  });

  it.each([
    ["MASTER 40+ WOMEN", { code: "M40", gender: "F" }],
    ["MASTER 50+ MEN", { code: "M50", gender: "M" }],
    ["MASTER 60+ WOMEN", { code: "M60", gender: "F" }],
    ["MASTER 70+ MEN", { code: "M70", gender: "M" }],
    ["MASTER 80+ MEN", { code: "M80", gender: "M" }],
  ] as const)("parses the singular spelling %s", (label, expected) => {
    expect(parseAgeCategory(label)).toEqual(expected);
  });

  it("is case-insensitive and trims whitespace", () => {
    expect(parseAgeCategory("  u/09 girls  ")).toEqual({
      code: "U09",
      gender: "F",
    });
  });

  it("returns null for an unrecognised label", () => {
    expect(parseAgeCategory("OPEN")).toBeNull();
    expect(parseAgeCategory("SENIORS")).toBeNull();
    expect(parseAgeCategory("")).toBeNull();
  });

  it("returns null for a Masters band without the MASTER or MASTERS word", () => {
    expect(parseAgeCategory("80+ MEN")).toBeNull();
    expect(parseAgeCategory("MSTRS 80+ MEN")).toBeNull();
  });

  it.each(AGE_CATEGORY_LABELS)(
    "AGE_CATEGORY_LABELS entry %s parses successfully",
    (label) => {
      expect(parseAgeCategory(label)).not.toBeNull();
    },
  );
});

describe("ageCategoryLabel", () => {
  it("finds the label for every code and gender a label parses to", () => {
    for (const label of AGE_CATEGORY_LABELS) {
      const parsed = parseAgeCategory(label)!;
      expect(ageCategoryLabel(parsed.code, parsed.gender)).toBe(label);
    }
  });

  it("has a Masters 80+ label for each gender", () => {
    expect(ageCategoryLabel("M80", "F")).toBe("MASTERS 80+ WOMEN");
    expect(ageCategoryLabel("M80", "M")).toBe("MASTERS 80+ MEN");
  });

  it("is null for a code with no label", () => {
    expect(ageCategoryLabel("TST", "M")).toBeNull();
  });
});
