import { describe, expect, it } from "vitest";

import { headerModel } from "@/lib/header/header";

const associations = [
  {
    id: 1,
    name: "Fictional North",
    addressName: "fictional-north",
    isAdmin: true,
  },
  {
    id: 2,
    name: "Pretend Cape",
    addressName: "pretend-cape",
    isAdmin: false,
  },
];
const leagues = [
  {
    id: 10,
    name: "Round 1",
    leagueDate: "2026-03-01",
    associationId: 1,
    names: {
      association: "fictional-north",
      organization: "fictional-high",
      league: "round-1-2026-03-01",
    },
  },
  {
    id: 11,
    name: "Round 2",
    leagueDate: "2026-05-01",
    associationId: 1,
    names: {
      association: "fictional-north",
      organization: "fictional-high",
      league: "round-2-2026-05-01",
    },
  },
  {
    id: 20,
    name: "Cape Cup",
    leagueDate: "2026-04-01",
    associationId: 2,
    names: {
      association: "pretend-cape",
      organization: "pretend-club",
      league: "cape-cup-2026-04-01",
    },
  },
];

describe("headerModel", () => {
  it("shows the Association and no League switcher on an Association page", () => {
    const model = headerModel({
      pathname: "/fictional-north/org/fictional-high",
      associations,
      leagues,
      remembered: null,
    });
    expect(model.association).toEqual({
      kind: "switcher",
      label: "Fictional North",
    });
    expect(model.league).toBeNull();
  });

  it("shows the League switcher inside a League, newest date first", () => {
    const model = headerModel({
      pathname:
        "/fictional-north/org/fictional-high/leagues/round-1-2026-03-01/timer/2",
      associations,
      leagues,
      remembered: null,
    });
    expect(model.league?.label).toBe("Round 1");
    expect(model.league?.options.map((l) => l.id)).toEqual([11, 10]);
  });

  it("offers New league only to Admins", () => {
    const admin = headerModel({
      pathname:
        "/fictional-north/org/fictional-high/leagues/round-1-2026-03-01",
      associations,
      leagues,
      remembered: null,
    });
    const member = headerModel({
      pathname: "/pretend-cape/org/pretend-club/leagues/cape-cup-2026-04-01",
      associations,
      leagues,
      remembered: null,
    });
    expect(admin.league?.canCreate).toBe(true);
    expect(member.league?.canCreate).toBe(false);
  });

  it("falls back to the remembered Association on Profile", () => {
    const model = headerModel({
      pathname: "/profile",
      associations,
      leagues,
      remembered: "pretend-cape",
    });
    expect(model.association).toEqual({
      kind: "switcher",
      label: "Pretend Cape",
    });
    expect(model.league).toBeNull();
  });

  it("says Select association when nothing is remembered or it's stale", () => {
    for (const remembered of [null, "unknown"]) {
      const model = headerModel({
        pathname: "/associations/pending-invitation",
        associations,
        leagues,
        remembered,
      });
      expect(model.association).toEqual({
        kind: "switcher",
        label: "Select association",
      });
    }
  });

  it("shows plain New association text on the create page", () => {
    const model = headerModel({
      pathname: "/associations/new",
      associations: [],
      leagues: [],
      remembered: null,
    });
    expect(model.association).toEqual({
      kind: "text",
      label: "New association",
    });
  });

  it("treats an Association the user isn't in as the fallback", () => {
    const model = headerModel({
      pathname: "/unknown/org/fictional-high/leagues/round-1-2026-03-01",
      associations,
      leagues,
      remembered: null,
    });
    expect(model.association.label).toBe("Select association");
    expect(model.league).toBeNull();
  });

  it("has no League under another Organization's or Association's name", () => {
    for (const pathname of [
      "/fictional-north/org/pretend-club/leagues/round-1-2026-03-01",
      "/pretend-cape/org/fictional-high/leagues/round-1-2026-03-01",
    ]) {
      const model = headerModel({
        pathname,
        associations,
        leagues,
        remembered: null,
      });
      expect(model.league).toBeNull();
    }
  });
});
