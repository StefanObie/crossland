import { describe, expect, it } from "vitest";

import { parseAthleteNo, parseBibPayload } from "./payload";

describe("parseBibPayload", () => {
  it("extracts the athlete number from a valid bib payload", () => {
    expect(parseBibPayload("BCL-90106")).toBe(90106);
  });

  it("rejects payloads without the bib prefix", () => {
    expect(parseBibPayload("90106")).toBeNull();
    expect(parseBibPayload("https://example.com")).toBeNull();
  });

  it("rejects a prefix with non-numeric or empty content", () => {
    expect(parseBibPayload("BCL-")).toBeNull();
    expect(parseBibPayload("BCL-74O9")).toBeNull();
    expect(parseBibPayload("BCL--90106")).toBeNull();
  });
});

describe("parseAthleteNo", () => {
  it("reads a typed athlete number, also with spaces around it", () => {
    expect(parseAthleteNo("90106")).toBe(90106);
    expect(parseAthleteNo("  90106 ")).toBe(90106);
  });

  it("refuses an empty field or one with only spaces", () => {
    expect(parseAthleteNo("")).toBeNull();
    expect(parseAthleteNo("   ")).toBeNull();
  });

  it("refuses letters, decimals, 0 and negative numbers", () => {
    expect(parseAthleteNo("abc")).toBeNull();
    expect(parseAthleteNo("901O6")).toBeNull();
    expect(parseAthleteNo("9e4")).toBeNull();
    expect(parseAthleteNo("90106.5")).toBeNull();
    expect(parseAthleteNo("90106.0")).toBeNull();
    expect(parseAthleteNo("0")).toBeNull();
    expect(parseAthleteNo("-90106")).toBeNull();
  });
});
