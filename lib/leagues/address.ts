/** The names an address gives an Organization and the Association it is in. */
export interface OrganizationNames {
  association: string;
  organization: string;
}

/** The names a League's address gives it, as its pages get them in `params`. */
export interface LeagueNames extends OrganizationNames {
  league: string;
}

/** A League's row, with the names of what it is under. */
interface NamedLeagueRow {
  address_name: string;
  organization: {
    address_name: string;
    association: { address_name: string };
  };
}

/** The names in a League's address, from its row in the database. */
export function leagueNames({
  address_name,
  organization,
}: NamedLeagueRow): LeagueNames {
  return {
    association: organization.association.address_name,
    organization: organization.address_name,
    league: address_name,
  };
}

/** What the database knows a League and its Association by. */
export interface LeagueIds {
  associationId: number;
  leagueId: number;
}

/** A League: its ids, and the names in its address. */
export interface LeagueRef extends LeagueIds {
  names: LeagueNames;
}

/** The screens that run once per heat, and so can address a single heat.
 * "call-room-swim" addresses a swim heat; the others a run heat. */
export type HeatScreenAddress =
  | "position"
  | "call-room"
  | "call-room-swim"
  | "timer"
  | "reconcile";

export type LeagueScreenAddress =
  | HeatScreenAddress
  | "medals"
  | "start-list"
  | "swim"
  | "export"
  | "export-xml"
  | "export-xlsx"
  | "team"
  | "results"
  | "settings"
  | "bibs-pdf";

const PATH: Record<LeagueScreenAddress, string> = {
  position: "/position",
  "call-room": "/call-room",
  "call-room-swim": "/call-room/swim",
  timer: "/timer",
  reconcile: "/reconcile",
  medals: "/medals",
  settings: "/settings",
  "start-list": "/settings/start-list",
  swim: "/settings/swim",
  export: "/settings/export",
  "export-xml": "/settings/export/xml",
  "export-xlsx": "/settings/export/xlsx",
  team: "/settings/team",
  results: "/settings/results",
  "bibs-pdf": "/settings/start-list/bibs/pdf",
};

/** An Association's address, which forwards to its only Organization. */
export function associationAddress(association: string): string {
  return `/${association}`;
}

export function organizationAddress({
  association,
  organization,
}: OrganizationNames): string {
  return `${associationAddress(association)}/org/${organization}`;
}

/**
 * The one place a League address is built (ADR 0004): the League home with no
 * screen, otherwise that screen, and for the per-heat screens optionally one
 * heat. Nothing else builds a League path by hand.
 */
export function leagueAddress(names: LeagueNames): string;
export function leagueAddress(
  names: LeagueNames,
  screen: HeatScreenAddress,
  heat?: number,
): string;
export function leagueAddress(
  names: LeagueNames,
  screen: LeagueScreenAddress,
): string;
export function leagueAddress(
  names: LeagueNames,
  screen?: LeagueScreenAddress,
  heat?: number,
): string {
  const home = `${organizationAddress(names)}/leagues/${names.league}`;
  if (screen === undefined) return home;
  const path = `${home}${PATH[screen]}`;
  return heat === undefined ? path : `${path}/${heat}`;
}

const NAMES_PATH =
  /^\/([a-z0-9-]+)\/org\/([a-z0-9-]+)(?:\/leagues\/([a-z0-9-]+))?(?:\/|$)/;

/**
 * The names in the address of an Organization or anything under it, or null on
 * any other page. They are only what the address says: nothing here checks
 * that they exist.
 */
export function readAddress(
  pathname: string,
): (OrganizationNames & { league: string | null }) | null {
  const match = NAMES_PATH.exec(pathname);
  if (!match) return null;
  const [, association, organization, league] = match;
  return { association, organization, league: league ?? null };
}

/**
 * The date in a League's address name, which private.free_address_name puts
 * after the name and before any counter. Null when there is none.
 */
export function leagueDateIn(league: string): string | null {
  return /-(\d{4}-\d{2}-\d{2})(?:-\d+)?$/.exec(league)?.[1] ?? null;
}
