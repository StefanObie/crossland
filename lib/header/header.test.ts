import { describe, expect, it } from "vitest";

import { headerModel } from "@/lib/header/header";

const associations = [
  { id: 1, name: "Gauteng North", isAdmin: true },
  { id: 2, name: "Western Cape", isAdmin: false },
];
const leagues = [
  { id: 10, name: "Round 1", leagueDate: "2026-03-01", associationId: 1 },
  { id: 11, name: "Round 2", leagueDate: "2026-05-01", associationId: 1 },
  { id: 20, name: "Cape Cup", leagueDate: "2026-04-01", associationId: 2 },
];

describe("headerModel", () => {
  it("shows the Association and no League switcher on an Association page", () => {
    const model = headerModel({
      pathname: "/associations/1",
      associations,
      leagues,
      remembered: null,
    });
    expect(model.association).toEqual({
      kind: "switcher",
      label: "Gauteng North",
    });
    expect(model.league).toBeNull();
  });

  it("shows the League switcher inside a League, newest date first", () => {
    const model = headerModel({
      pathname: "/associations/1/leagues/10/timer/2",
      associations,
      leagues,
      remembered: null,
    });
    expect(model.league?.label).toBe("Round 1");
    expect(model.league?.options.map((l) => l.id)).toEqual([11, 10]);
  });

  it("offers New league only to Admins", () => {
    const admin = headerModel({
      pathname: "/associations/1/leagues/10",
      associations,
      leagues,
      remembered: null,
    });
    const member = headerModel({
      pathname: "/associations/2/leagues/20",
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
      remembered: 2,
    });
    expect(model.association).toEqual({
      kind: "switcher",
      label: "Western Cape",
    });
    expect(model.league).toBeNull();
  });

  it("says Select association when nothing is remembered or it's stale", () => {
    for (const remembered of [null, 99]) {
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
      pathname: "/associations/99/leagues/5",
      associations,
      leagues,
      remembered: null,
    });
    expect(model.association.label).toBe("Select association");
    expect(model.league).toBeNull();
  });
});
