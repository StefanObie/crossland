import { describe, expect, it } from "vitest";

import { landingAddress, resolveLanding } from "@/lib/associations/landing";
import { anAssociation, type Held } from "@/lib/associations/testing";

/** An Association with an Organization for each of `held`: high, then club. */
const north = (held: Held["held"][], isAssociationAdmin = false) =>
  anAssociation(
    {
      id: 1,
      name: "Fictional North",
      addressName: "north",
      organizations: held.map((role, index) => ({
        id: 10 + index,
        name: ["Fictional High", "Imaginary Club"][index],
        addressName: ["high", "club"][index],
        held: role,
      })),
    },
    isAssociationAdmin,
  );
const cape = anAssociation({
  id: 2,
  name: "Pretend Cape",
  addressName: "cape",
  organizations: [
    { id: 20, name: "Pretend Cape", addressName: "cape", held: "member" },
  ],
});
const high = { association: "north", organization: "high" };
const club = { association: "north", organization: "club" };

describe("resolveLanding", () => {
  it("returns the Organization visited last", () => {
    const both = north(["member", "member"]);
    expect(resolveLanding([both, cape], "north/club")).toEqual(club);
    expect(resolveLanding([both, cape], "cape/cape")).toEqual({
      association: "cape",
      organization: "cape",
    });
  });

  it("returns the one an Association Admin visited last, without being a Member", () => {
    const admin = north(["nothing", "nothing"], true);
    expect(resolveLanding([admin], "north/club")).toEqual(club);
  });

  it("ignores one the user can't open or no longer can", () => {
    const one = north(["member", "nothing"]);
    expect(resolveLanding([one], "north/club")).toEqual(high);
    expect(resolveLanding([one, cape], "north/club")).toBeNull();
    expect(resolveLanding([one], "gone/high")).toEqual(high);
    expect(resolveLanding([one], "north")).toEqual(high);
  });

  it("returns the only Organization when nothing is remembered", () => {
    expect(resolveLanding([north(["member"])], undefined)).toEqual(high);
    expect(resolveLanding([north(["nothing", "admin"])], undefined)).toEqual(
      club,
    );
  });

  it("returns the only one an Association Admin is a Member of", () => {
    expect(
      resolveLanding([north(["admin", "nothing"], true)], undefined),
    ).toEqual(high);
  });

  it("returns the Association for its Admin who is a Member of no Organization", () => {
    expect(
      resolveLanding([north(["nothing", "nothing"], true)], undefined),
    ).toEqual({ association: "north", organization: null });
  });

  it("returns nothing when there are several to choose from", () => {
    expect(resolveLanding([north(["member", "member"])], undefined)).toBeNull();
    expect(resolveLanding([north(["member"]), cape], undefined)).toBeNull();
    expect(
      resolveLanding([north(["nothing", "nothing"], true), cape], undefined),
    ).toBeNull();
  });

  it("returns nothing for no Associations", () => {
    expect(resolveLanding([], undefined)).toBeNull();
  });
});

describe("landingAddress", () => {
  it("is the page of the Organization, or else of the Association", () => {
    expect(landingAddress(high)).toBe("/north/org/high");
    expect(landingAddress({ association: "north", organization: null })).toBe(
      "/north",
    );
  });

  it("is Profile, which lists them all, without a landing", () => {
    expect(landingAddress(null)).toBe("/profile");
  });
});
