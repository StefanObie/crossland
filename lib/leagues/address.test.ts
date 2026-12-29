import { describe, expect, it } from "vitest";

import {
  associationAddress,
  leagueAddress,
  addressSettingsPage,
  addressWithName,
  forwardedPath,
  leagueAddressName,
  leagueDateIn,
  leagueNamePart,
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

describe("leagueAddressName", () => {
  it("tidies what an Admin types and puts the League's date after it", () => {
    expect(leagueAddressName(" Final: Day 2! ", "2027-03-06")).toBe(
      "final-day-2-2027-03-06",
    );
  });

  it("doesn't add the date to a whole address name that has it", () => {
    expect(leagueAddressName("final-2027-03-06", "2027-03-06")).toBe(
      "final-2027-03-06",
    );
    // The way back to one the database gave a counter.
    expect(leagueAddressName("final-2027-03-06-2", "2027-03-06")).toBe(
      "final-2027-03-06-2",
    );
    expect(leagueAddressName("final-2026-03-07", "2027-03-06")).toBe(
      "final-2026-03-07-2027-03-06",
    );
  });

  it("is empty when nothing usable is typed", () => {
    expect(leagueAddressName(" !? ", "2027-03-06")).toBe("");
  });
});

describe("leagueNamePart", () => {
  it("is what stands before the date and any counter", () => {
    expect(leagueNamePart("league-1-2027-03-06")).toBe("league-1");
    expect(leagueNamePart("league-1-2027-03-06-2")).toBe("league-1");
  });
});

describe("the address of what an Admin gives a new name", () => {
  const names = { association: "north", organization: "high" };
  const association = { level: "association", id: 1, names } as const;
  const organization = { level: "organization", id: 1, names } as const;
  const final = {
    level: "league",
    id: 1,
    names: { ...names, league: "final-2027-03-06" },
    leagueDate: "2027-03-06",
  } as const;

  it("has the new name in its own place", () => {
    expect(addressWithName(association, "new")).toBe("/new");
    expect(addressWithName(organization, "new")).toBe("/north/org/new");
    expect(addressWithName(final, "new-2027-03-06")).toBe(
      "/north/org/high/leagues/new-2027-03-06",
    );
  });

  it("leads back to the page where it was changed", () => {
    expect(addressSettingsPage(association, "new")).toBe(
      "/new/org/high?tab=address",
    );
    const withItsOwnPage = {
      ...association,
      names: { association: "north" },
    };
    expect(addressSettingsPage(withItsOwnPage, "new")).toBe("/new?tab=address");
    expect(addressSettingsPage(organization, "new")).toBe(
      "/north/org/new?tab=address",
    );
    expect(addressSettingsPage(final, "new-2027-03-06")).toBe(
      "/north/org/high/leagues/new-2027-03-06/settings/results",
    );
  });
});

describe("forwardedPath", () => {
  const from = "/north/org/high/leagues/old-2027-03-06";
  const to = "/south/org/high/leagues/new-2027-03-06";

  it("keeps what comes after the part that changed", () => {
    expect(forwardedPath(from, from, to)).toBe(to);
    expect(forwardedPath(`${from}/timer/1`, from, to)).toBe(`${to}/timer/1`);
    expect(
      forwardedPath("/north/org/high?tab=address", "/north/org/high", "/south"),
    ).toBe("/south?tab=address");
    expect(forwardedPath("/north?tab=swim", "/north", "/south")).toBe(
      "/south?tab=swim",
    );
  });

  it("leads to the top of the new address when it can't tell the rest", () => {
    expect(forwardedPath(null, from, to)).toBe(to);
    expect(forwardedPath("/elsewhere", from, to)).toBe(to);
    expect(forwardedPath(`${from}-2/timer`, from, to)).toBe(to);
  });
});
