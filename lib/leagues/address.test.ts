import { describe, expect, it } from "vitest";

import {
  associationAddress,
  leagueAddress,
  leagueDateIn,
  organizationAddress,
  readAddress,
  type LeagueScreenAddress,
} from "./address";

const league = {
  association: "fictional-north",
  organization: "fictional-high",
  league: "league-1-2027-03-06",
};
const base = "/fictional-north/org/fictional-high/leagues/league-1-2027-03-06";

describe("associationAddress and organizationAddress", () => {
  it("address the pages above a League", () => {
    expect(associationAddress("fictional-north")).toBe("/fictional-north");
    expect(organizationAddress(league)).toBe(
      "/fictional-north/org/fictional-high",
    );
  });
});

describe("leagueAddress", () => {
  it("addresses the League home", () => {
    expect(leagueAddress(league)).toBe(base);
  });

  it.each<[LeagueScreenAddress, string]>([
    ["settings", "/settings"],
    ["start-list", "/settings/start-list"],
    ["team", "/settings/team"],
    ["results", "/settings/results"],
    ["swim", "/settings/swim"],
    ["export", "/settings/export"],
    ["export-xml", "/settings/export/xml"],
    ["export-xlsx", "/settings/export/xlsx"],
    ["bibs-pdf", "/settings/start-list/bibs/pdf"],
  ])("addresses the %s screen", (screen, path) => {
    expect(leagueAddress(league, screen)).toBe(`${base}${path}`);
  });

  it.each(["position", "call-room", "timer", "reconcile"] as const)(
    "addresses the %s screen with and without a heat",
    (screen) => {
      expect(leagueAddress(league, screen)).toBe(`${base}/${screen}`);
      expect(leagueAddress(league, screen, 3)).toBe(`${base}/${screen}/3`);
    },
  );

  it("addresses a swim heat of the Call room", () => {
    expect(leagueAddress(league, "call-room-swim", 2)).toBe(
      `${base}/call-room/swim/2`,
    );
  });
});

describe("readAddress", () => {
  it("reads the names back from any page of a League", () => {
    expect(readAddress(base)).toEqual(league);
    expect(readAddress(`${base}/settings/start-list`)).toEqual(league);
  });

  it("has no League on an Organization page", () => {
    const names = {
      association: "fictional-north",
      organization: "fictional-high",
      league: null,
    };
    expect(readAddress("/fictional-north/org/fictional-high")).toEqual(names);
    expect(readAddress("/fictional-north/org/fictional-high/")).toEqual(names);
  });

  it("is null on every other page", () => {
    for (const path of [
      "/",
      "/profile",
      "/associations",
      "/associations/new",
      "/results/fictional-high-league-1",
      "/fictional-north",
      "/fictional-north/org",
    ]) {
      expect(readAddress(path)).toBeNull();
    }
  });
});

describe("leagueDateIn", () => {
  it("reads the date every League's address name holds", () => {
    expect(leagueDateIn("league-1-2027-03-06")).toBe("2027-03-06");
  });

  it("isn't misled by a counter or by numbers in the League's name", () => {
    expect(leagueDateIn("league-1-2027-03-06-2")).toBe("2027-03-06");
    expect(leagueDateIn("2026-2027-03-06")).toBe("2027-03-06");
  });

  it("is null for a name without one, which no League has", () => {
    expect(leagueDateIn("league-1")).toBeNull();
  });
});
