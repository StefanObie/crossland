import {
  hasSettings,
  homeTiles,
  type HomeTile,
  type LeagueAccess,
  type LeagueRole,
} from "@/lib/access/roles";
import type { Landing } from "@/lib/associations/landing";
import {
  hasSeveralOrganizations,
  type MyAssociation,
} from "@/lib/associations/memberships";
import {
  headerModel,
  leaguesIn,
  openLeague,
  openPlace,
  placeName,
  type HeaderLeague,
  type HeaderModel,
} from "@/lib/header/header";
import {
  associationAddress,
  leagueAddress,
  organizationAddress,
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
  /** The open Organization's page. Null when none is open, or when it is the
   * Association's only one, whose page the link above leads to. */
  organization: { href: string; active: boolean } | null;
  /** The Organization a new League is hosted by, and what the screen calls it.
   * Null when none is open or the user isn't its Admin. */
  newLeagueIn: { id: number; name: string } | null;
  /** The League the navigation is about: the open one, otherwise the nearest
   * of the open Organization, or of the Association when none is open. Null
   * when the Member can see no League there. */
  league: {
    id: number;
    label: string;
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

const HEAT_SCREEN =
  /\/(?:timer|position|reconcile|call-room|call-room\/swim)\/\d+\/?$/;

/** Whether a path is one of the per-heat screens (ADR 0004 addresses). */
export function isHeatScreen(pathname: string): boolean {
  return Boolean(readAddress(pathname)?.league) && HEAT_SCREEN.test(pathname);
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
  associations: MyAssociation[];
  leagues: HeaderLeague[];
  team: NavTeamEntry[];
  remembered: Landing | null;
  today: string;
}): NavModel {
  const header = headerModel({ pathname, associations, leagues, remembered });
  const place = openPlace(pathname, associations, remembered);
  const heatScreen = isHeatScreen(pathname);

  if (!place) {
    return {
      header,
      association: { href: "/associations", active: false },
      organization: null,
      newLeagueIn: null,
      league: null,
      heatScreen,
    };
  }

  const { association, organization } = place;
  const several = hasSeveralOrganizations(association);
  const address = readAddress(pathname);
  const isOrganizationPage = address !== null && address.league === null;
  const associationHref = associationAddress(association.addressName);
  const newLeagueIn = organization?.isAdmin
    ? { id: organization.id, name: placeName(place) }
    : null;

  const options = leaguesIn(place, leagues);
  const chosen = openLeague(pathname, options) ?? nearestLeague(options, today);

  return {
    header,
    association: {
      href: associationHref,
      // It forwards to an only Organization, so then this is that one's page.
      active: several ? pathname === associationHref : isOrganizationPage,
    },
    organization:
      several && organization
        ? {
            href: organizationAddress({
              association: association.addressName,
              organization: organization.addressName,
            }),
            active: isOrganizationPage,
          }
        : null,
    newLeagueIn,
    league: chosen && {
      id: chosen.id,
      label: chosen.name,
      options,
      canCreate: newLeagueIn !== null,
      ...leagueLinks(chosen, association, team, pathname),
    },
    heatScreen,
  };
}

function leagueLinks(
  league: HeaderLeague,
  association: MyAssociation,
  team: NavTeamEntry[],
  pathname: string,
) {
  const host = association.organizations.find(
    (o) => o.addressName === league.names.organization,
  );
  const access: LeagueAccess = {
    isAdmin: host?.isAdmin ?? false,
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
