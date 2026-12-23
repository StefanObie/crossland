import { describe, expect, it } from "vitest";

import { resolveLanding } from "@/lib/associations/landing";

describe("resolveLanding", () => {
  it("returns the remembered Association when the user is still a Member", () => {
    expect(resolveLanding([1, 2, 3], 2)).toBe(2);
  });

  it("ignores a remembered Association the user has left", () => {
    expect(resolveLanding([1, 3], 2)).toBe("picker");
    expect(resolveLanding([3], 2)).toBe(3);
  });

  it("returns the only Association when nothing is remembered", () => {
    expect(resolveLanding([4], null)).toBe(4);
  });

  it("returns the picker for several Associations with nothing remembered", () => {
    expect(resolveLanding([1, 2], null)).toBe("picker");
  });

  it("returns the picker for no Associations", () => {
    expect(resolveLanding([], null)).toBe("picker");
  });
});

describe("rememberedAssociationId", () => {
  it("parses a cookie value, treating anything else as nothing remembered", async () => {
    const { rememberedAssociationId } =
      await import("@/lib/associations/landing");
    expect(rememberedAssociationId("12")).toBe(12);
    expect(rememberedAssociationId(undefined)).toBeNull();
    expect(rememberedAssociationId("abc")).toBeNull();
    expect(rememberedAssociationId("0")).toBeNull();
  });
});
