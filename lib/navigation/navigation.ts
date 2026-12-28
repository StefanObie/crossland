import {
  hasSettings,
  homeTiles,
  type HomeTile,
  type LeagueAccess,
  type LeagueRole,
} from "@/lib/access/roles";
import {
  headerModel,
  openLeague,
  type HeaderLeague,
  type HeaderModel,
  type HeaderAssociation,
} from "@/lib/header/header";
import {
  associationAddress,
  leagueAddress,
  readAddress,
} from "@/lib/leagues/address";

/** A Role the signed-in Member currently holds on a League's team. */
export interface NavTeamEntry {
  leagueId: number;
  role: LeagueRole;
}

export const SCREEN_LABEL: Record<HomeTile, string> = {
  "call-room": "Run call room",
  "call-room-swim": "Swim call room",
  position: "Position",
  timer: "Timer",
  reconcile: "Reconcile",
  medals: "Medals",
};

export interface NavScreen {
  screen: HomeTile;
  label: string;
  href: string;
  active: boolean;
}

export interface NavModel {
  header: HeaderModel;
  association: { href: string; active: boolean };
  /** The League the navigation is about: the open one, otherwise the
   * Association's nearest. Null when the Member can see no League in it. */
  league: {
    id: number;
    label: string;
    associationId: number;
    options: HeaderLeague[];
    canCreate: boolean;
    home: { href: string; active: boolean };
    screens: NavScreen[];
    /** Null when the Member can't use any League settings screen. */
    settings: { href: string; active: boolean } | null;
  } | null;
  /** A per-heat screen: its own bar owns the bottom of the phone screen. */
  heatScreen: boolean;
}

const HEAT_SCREEN_PATH =
  /^\/[^/]+\/org\/[^/]+\/leagues\/[^/]+\/(?:timer|position|reconcile|call-room|call-room\/swim)\/\d+\/?$/;

/** Whether a path is one of the per-heat screens (ADR 0004 addresses). */
export function isHeatScreen(pathname: string): boolean {
  return HEAT_SCREEN_PATH.test(pathname);
}

/**
 * The League someone most likely means when they aren't in one: today's,
 * otherwise the next one coming up, otherwise the most recent. Dates are ISO
 * `YYYY-MM-DD`, so they compare as strings.
 */
export function nearestLeague<T extends { leagueDate: string }>(
  leagues: T[],
  today: string,
): T | null {
  const upcoming = leagues
    .filter((l) => l.leagueDate >= today)
    .sort((a, b) => a.leagueDate.localeCompare(b.leagueDate));
  if (upcoming.length > 0) return upcoming[0];
  const past = [...leagues].sort((a, b) =>
    b.leagueDate.localeCompare(a.leagueDate),
  );
  return past[0] ?? null;
}

/** The heat to land on when switching a Call room between run and swim: the
 * same number if the other side has it, otherwise its first heat. */
export function counterpartHeat(heat: number, heats: number[]): number | null {
  if (heats.includes(heat)) return heat;
  return heats.length > 0 ? Math.min(...heats) : null;
}

/** What the fixed navigation shows for a page, and where each link goes. */
export function navModel({
  pathname,
  associations,
  leagues,
  team,
  remembered,
  today,
}: {
  pathname: string;
  associations: HeaderAssociation[];
  leagues: HeaderLeague[];
  team: NavTeamEntry[];
  remembered: string | null;
  today: string;
}): NavModel {
  const header = headerModel({ pathname, associations, leagues, remembered });
  const address = readAddress(pathname);
  const addressName = address ? address.association : remembered;
  const association = associations.find((a) => a.addressName === addressName);
  const heatScreen = isHeatScreen(pathname);

  if (!association) {
    return {
      header,
      association: { href: "/associations", active: false },
      league: null,
      heatScreen,
    };
  }

  const options = leagues
    .filter((l) => l.associationId === association.id)
    .sort((a, b) => b.leagueDate.localeCompare(a.leagueDate));
  const chosen = openLeague(pathname, options) ?? nearestLeague(options, today);

  return {
    header,
    association: {
      href: associationAddress(association.addressName),
      // That address forwards to its Organization, so this is its page.
      active: address !== null && address.league === null,
    },
    league: chosen && {
      id: chosen.id,
      label: chosen.name,
      associationId: association.id,
      options,
      canCreate: association.isAdmin,
      ...leagueLinks(chosen, association, team, pathname),
    },
    heatScreen,
  };
}

function leagueLinks(
  league: HeaderLeague,
  association: HeaderAssociation,
  team: NavTeamEntry[],
  pathname: string,
) {
  const access: LeagueAccess = {
    isAdmin: association.isAdmin,
    roles: team.filter((e) => e.leagueId === league.id).map((e) => e.role),
  };
  const within = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const home = leagueAddress(league.names);
  const settings = leagueAddress(league.names, "settings");
  const swimCallRoom = leagueAddress(league.names, "call-room-swim");

  return {
    home: { href: home, active: pathname === home },
    screens: homeTiles(access).map((screen) => {
      const href = leagueAddress(league.names, screen);
      return {
        screen,
        label: SCREEN_LABEL[screen],
        href,
        // The swim side's address sits under the run side's.
        active:
          within(href) && (screen !== "call-room" || !within(swimCallRoom)),
      };
    }),
    settings: hasSettings(access)
      ? { href: settings, active: within(settings) }
      : null,
  };
}
