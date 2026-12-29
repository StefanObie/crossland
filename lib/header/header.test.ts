import { describe, expect, it } from "vitest";

import { anAssociation, type Held } from "@/lib/associations/testing";
import { headerModel, visitedOrganization } from "@/lib/header/header";

// Each has one Organization, with a name of its own.
const associations = [
  anAssociation({
    id: 1,
    name: "Fictional North",
    addressName: "fictional-north",
    organizations: [
      {
        id: 10,
        name: "Fictional High",
        addressName: "fictional-high",
        held: "admin",
      },
    ],
  }),
  anAssociation({
    id: 2,
    name: "Pretend Cape",
    addressName: "pretend-cape",
    organizations: [
      {
        id: 20,
        name: "Pretend Club",
        addressName: "pretend-club",
        held: "member",
      },
    ],
  }),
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
      remembered: {
        association: "pretend-cape",
        organization: "pretend-club",
      },
    });
    expect(model.association).toEqual({
      kind: "switcher",
      label: "Pretend Cape",
    });
    expect(model.league).toBeNull();
  });

  it("says Select association when nothing is remembered or it's stale", () => {
    for (const remembered of [
      null,
      { association: "unknown", organization: "fictional-high" },
    ]) {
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

describe("headerModel in an Association with several Organizations", () => {
  /** Admin of the first and what `club` says in the second. */
  const several = (club: Held["held"]) => [
    anAssociation({
      id: 1,
      name: "Fictional North",
      addressName: "fictional-north",
      organizations: [
        {
          id: 10,
          name: "Fictional High",
          addressName: "fictional-high",
          held: "admin",
        },
        {
          id: 11,
          name: "Imaginary Club",
          addressName: "imaginary-club",
          held: club,
        },
      ],
    }),
  ];
  const clubLeague = {
    id: 12,
    name: "Club Night",
    leagueDate: "2026-04-01",
    associationId: 1,
    names: {
      association: "fictional-north",
      organization: "imaginary-club",
      league: "club-night-2026-04-01",
    },
  };
  const header = (
    pathname: string,
    { club = "member" as Held["held"], remembered = null as Remembered } = {},
  ) =>
    headerModel({
      pathname,
      associations: several(club),
      leagues: [...leagues, clubLeague],
      remembered,
    });
  type Remembered = Parameters<typeof headerModel>[0]["remembered"];

  it("shows the Association's name on its page", () => {
    const model = header("/fictional-north");
    expect(model.association.label).toBe("Fictional North");
    expect(model.league).toBeNull();
  });

  it("shows the Organization's name on its page", () => {
    expect(
      header("/fictional-north/org/imaginary-club").association.label,
    ).toBe("Imaginary Club");
  });

  it("shows the Association's name at an Organization the user can't open", () => {
    expect(
      header("/fictional-north/org/imaginary-club", { club: "nothing" })
        .association.label,
    ).toBe("Fictional North");
  });

  it("lists only the Leagues of the open one's Organization", () => {
    const round = header(
      "/fictional-north/org/fictional-high/leagues/round-1-2026-03-01",
    );
    expect(round.league?.options.map((l) => l.id)).toEqual([11, 10]);
    const club = header(
      "/fictional-north/org/imaginary-club/leagues/club-night-2026-04-01",
    );
    expect(club.association.label).toBe("Imaginary Club");
    expect(club.league?.options.map((l) => l.id)).toEqual([12]);
  });

  it("offers New league only to an Admin of the open League's Organization", () => {
    expect(
      header("/fictional-north/org/fictional-high/leagues/round-1-2026-03-01")
        .league?.canCreate,
    ).toBe(true);
    expect(
      header(
        "/fictional-north/org/imaginary-club/leagues/club-night-2026-04-01",
      ).league?.canCreate,
    ).toBe(false);
  });

  it("falls back to the remembered Organization on Profile", () => {
    const organization = "imaginary-club";
    expect(
      header("/profile", {
        remembered: { association: "fictional-north", organization },
      }).association.label,
    ).toBe("Imaginary Club");
    expect(
      header("/profile", {
        remembered: { association: "fictional-north", organization: null },
      }).association.label,
    ).toBe("Fictional North");
  });

  it("remembers a visit to any page of an Organization the user can open", () => {
    const club = "/fictional-north/org/imaginary-club";
    const visited = "fictional-north/imaginary-club";
    expect(visitedOrganization(club, several("member"))).toBe(visited);
    expect(
      visitedOrganization(
        `${club}/leagues/club-night-2026-04-01/timer/1`,
        several("member"),
      ),
    ).toBe(visited);
    expect(visitedOrganization(club, several("nothing"))).toBeNull();
    for (const elsewhere of ["/fictional-north", "/profile"]) {
      expect(visitedOrganization(elsewhere, several("member"))).toBeNull();
    }
  });
});
