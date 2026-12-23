import { describe, expect, it } from "vitest";

import { parseBibPayload } from "./payload";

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
