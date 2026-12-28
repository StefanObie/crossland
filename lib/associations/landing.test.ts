import { describe, expect, it } from "vitest";

import { resolveLanding } from "@/lib/associations/landing";

describe("resolveLanding", () => {
  it("returns the remembered Association when the user is still a Member", () => {
    expect(resolveLanding(["north", "south", "west"], "south")).toBe("south");
  });

  it("ignores a remembered Association the user has left", () => {
    expect(resolveLanding(["north", "west"], "south")).toBeNull();
    expect(resolveLanding(["west"], "south")).toBe("west");
  });

  it("returns the only Association when nothing is remembered", () => {
    expect(resolveLanding(["north"], undefined)).toBe("north");
  });

  it("returns nothing for several Associations with nothing remembered", () => {
    expect(resolveLanding(["north", "south"], undefined)).toBeNull();
  });

  it("returns nothing for no Associations", () => {
    expect(resolveLanding([], undefined)).toBeNull();
  });
});
