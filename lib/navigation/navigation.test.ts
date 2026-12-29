import { describe, expect, it } from "vitest";

import { anAssociation, type Held } from "@/lib/associations/testing";
import {
  counterpartHeat,
  isHeatScreen,
  navModel,
  nearestLeague,
} from "@/lib/navigation/navigation";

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
        held: "member",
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
        held: "admin",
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
    id: 12,
    name: "Round 3",
    leagueDate: "2026-07-01",
    associationId: 1,
    names: {
      association: "fictional-north",
      organization: "fictional-high",
      league: "round-3-2026-07-01",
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
const organization = "/fictional-north/org/fictional-high";
const home = `${organization}/leagues/round-2-2026-05-01`;

const model = (
  pathname: string,
  overrides: Partial<Parameters<typeof navModel>[0]> = {},
) =>
  navModel({
    pathname,
    associations,
    leagues,
    team: [{ leagueId: 11, role: "official" }],
    remembered: {
      association: "fictional-north",
      organization: "fictional-high",
    },
    today: "2026-05-01",
    ...overrides,
  });

describe("nearestLeague", () => {
  const dated = (leagueDate: string) => ({ leagueDate });

  it("prefers today's League", () => {
    expect(
      nearestLeague(
        [dated("2026-04-01"), dated("2026-05-01"), dated("2026-06-01")],
        "2026-05-01",
      ),
    ).toEqual(dated("2026-05-01"));
  });

  it("then the next one coming up", () => {
    expect(
      nearestLeague(
        [dated("2026-07-01"), dated("2026-06-01"), dated("2026-04-01")],
        "2026-05-01",
      ),
    ).toEqual(dated("2026-06-01"));
  });

  it("then the most recent", () => {
    expect(
      nearestLeague([dated("2026-01-01"), dated("2026-04-01")], "2026-05-01"),
    ).toEqual(dated("2026-04-01"));
  });

  it("is null with no Leagues", () => {
    expect(nearestLeague([], "2026-05-01")).toBeNull();
  });
});

describe("isHeatScreen", () => {
  it("matches the per-heat screens, run and swim", () => {
    expect(isHeatScreen(`${home}/timer/3`)).toBe(true);
    expect(isHeatScreen(`${home}/position/3`)).toBe(true);
    expect(isHeatScreen(`${home}/reconcile/3`)).toBe(true);
    expect(isHeatScreen(`${home}/call-room/3`)).toBe(true);
    expect(isHeatScreen(`${home}/call-room/swim/3`)).toBe(true);
  });

  it("doesn't match the heat pickers or other screens", () => {
    expect(isHeatScreen(`${home}/timer`)).toBe(false);
    expect(isHeatScreen(`${home}/call-room`)).toBe(false);
    expect(isHeatScreen(`${home}/call-room/swim`)).toBe(false);
    expect(isHeatScreen(`${home}/medals`)).toBe(false);
    expect(isHeatScreen(organization)).toBe(false);
  });
});

describe("counterpartHeat", () => {
  it("keeps the heat number when the other side has it", () => {
    expect(counterpartHeat(3, [1, 2, 3])).toBe(3);
  });

  it("falls back to the first heat", () => {
    expect(counterpartHeat(9, [4, 2, 3])).toBe(2);
  });

  it("is null when the other side has no heats", () => {
    expect(counterpartHeat(3, [])).toBeNull();
  });
});

describe("navModel", () => {
  it("uses the open League inside one", () => {
    const { league } = model(`${home}/medals`);
    expect(league?.id).toBe(11);
    expect(league?.settings).toEqual({
      href: `${home}/settings`,
      active: false,
    });
  });

  it("uses the nearest League outside one, so League settings always leads somewhere", () => {
    const { league, association } = model(organization, {
      today: "2026-06-01",
      team: [{ leagueId: 12, role: "official" }],
    });
    expect(association).toEqual({
      href: "/fictional-north",
      active: true,
    });
    expect(league?.id).toBe(12);
    expect(league?.settings?.href).toBe(
      `${organization}/leagues/round-3-2026-07-01/settings`,
    );
    expect(league?.settings?.active).toBe(false);
  });

  it("hides League settings from someone with no settings screen", () => {
    const { league } = model(home, {
      team: [{ leagueId: 11, role: "caller" }],
    });
    expect(league?.settings).toBeNull();
    expect(league?.screens.map((s) => s.screen)).toEqual([
      "call-room",
      "call-room-swim",
    ]);
  });

  it("gives an Admin every destination with no team entry", () => {
    const { league } = model("/pretend-cape/org/pretend-club", { team: [] });
    expect(league?.id).toBe(20);
    expect(league?.screens).toHaveLength(6);
    expect(league?.settings).not.toBeNull();
  });

  it("has no League when the Member can see none", () => {
    expect(model(organization, { leagues: [] }).league).toBeNull();
  });

  it("uses the remembered Association on a page that isn't in one", () => {
    const { association, league } = model("/profile");
    expect(association).toEqual({ href: "/fictional-north", active: false });
    expect(league?.home).toEqual({ href: home, active: false });
  });

  it("has no League or Association to link to without one", () => {
    const nav = model("/profile", { remembered: null });
    expect(nav.association.href).toBe("/associations");
    expect(nav.league).toBeNull();
  });

  it("marks one Call room side active at a time", () => {
    const active = (pathname: string) =>
      model(pathname)
        .league?.screens.filter((s) => s.active)
        .map((s) => s.screen);
    expect(active(`${home}/call-room`)).toEqual(["call-room"]);
    expect(active(`${home}/call-room/3`)).toEqual(["call-room"]);
    expect(active(`${home}/call-room/swim`)).toEqual(["call-room-swim"]);
    expect(active(`${home}/call-room/swim/3`)).toEqual(["call-room-swim"]);
  });

  it("keeps League settings active on its sub-pages", () => {
    expect(model(`${home}/settings/team`).league?.settings?.active).toBe(true);
    expect(model(home).league?.home.active).toBe(true);
    expect(model(`${home}/settings`).league?.home.active).toBe(false);
  });

  it("flags heat screens", () => {
    expect(model(`${home}/timer/2`).heatScreen).toBe(true);
    expect(model(home).heatScreen).toBe(false);
  });
});

describe("navModel with one Organization", () => {
  it("has no Organization of its own to link to", () => {
    expect(model(organization).organization).toBeNull();
    expect(model(home).organization).toBeNull();
  });

  it("makes a new League in it, under the Association's name", () => {
    expect(model("/pretend-cape/org/pretend-club").newLeagueIn).toEqual({
      id: 20,
      name: "Pretend Cape",
    });
    expect(model(organization).newLeagueIn).toBeNull();
  });
});

describe("navModel with several Organizations", () => {
  const clubPage = "/fictional-north/org/imaginary-club";
  const clubLeague = {
    id: 13,
    name: "Club Night",
    leagueDate: "2026-05-02",
    associationId: 1,
    names: {
      association: "fictional-north",
      organization: "imaginary-club",
      league: "club-night-2026-05-02",
    },
  };
  const several = (
    pathname: string,
    {
      high = "member" as Held["held"],
      club = "admin" as Held["held"],
      isAssociationAdmin = false,
    } = {},
  ) =>
    model(pathname, {
      associations: [
        anAssociation(
          {
            id: 1,
            name: "Fictional North",
            addressName: "fictional-north",
            organizations: [
              {
                id: 10,
                name: "Fictional High",
                addressName: "fictional-high",
                held: high,
              },
              {
                id: 11,
                name: "Imaginary Club",
                addressName: "imaginary-club",
                held: club,
              },
            ],
          },
          isAssociationAdmin,
        ),
      ],
      leagues: [...leagues, clubLeague],
      team: [],
    });

  it("links to the Association and the open Organization, one active at a time", () => {
    const onItsPage = several(clubPage);
    expect(onItsPage.association).toEqual({
      href: "/fictional-north",
      active: false,
    });
    expect(onItsPage.organization).toEqual({ href: clubPage, active: true });

    const inLeague = several(`${clubPage}/leagues/club-night-2026-05-02`);
    expect(inLeague.association.active).toBe(false);
    expect(inLeague.organization).toEqual({ href: clubPage, active: false });

    const above = several("/fictional-north");
    expect(above.association).toEqual({
      href: "/fictional-north",
      active: true,
    });
    expect(above.organization).toBeNull();
  });

  it("has the nearest League of the open Organization, or of them all", () => {
    expect(several(organization).league?.id).toBe(11);
    expect(several(clubPage).league?.id).toBe(13);
    // Round 2 is on the day itself, and Club Night the day after.
    expect(several("/fictional-north").league?.id).toBe(11);
    expect(
      several("/fictional-north").league?.options.map((l) => l.id),
    ).toEqual([12, 13, 11, 10]);
  });

  it("makes a new League in the open Organization, for its Admins", () => {
    const club = { id: 11, name: "Imaginary Club" };
    expect(several(clubPage).newLeagueIn).toEqual(club);
    expect(
      several(`${clubPage}/leagues/club-night-2026-05-02`).newLeagueIn,
    ).toEqual(club);
    expect(several(organization).newLeagueIn).toBeNull();
    expect(several(organization).league?.canCreate).toBe(false);
  });

  it("lets an Association Admin who is a Member of neither make one in each", () => {
    const held = {
      high: "nothing",
      club: "nothing",
      isAssociationAdmin: true,
    } as const;
    expect(several(organization, held).newLeagueIn?.id).toBe(10);
    expect(several(clubPage, held).newLeagueIn?.id).toBe(11);
    // No Organization is open there to host it.
    expect(several("/fictional-north", held).newLeagueIn).toBeNull();
    expect(several("/fictional-north", held).league?.canCreate).toBe(false);
  });

  it("gives an Admin of one Organization no League settings in another", () => {
    expect(several(organization).league?.settings).toBeNull();
    expect(several(clubPage).league?.settings).not.toBeNull();
  });
});
