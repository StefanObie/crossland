import { normaliseSlug } from "@/lib/results/slug";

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

/** An Association's address, which forwards to its Organization while it has
 * only one. */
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

/** What an Admin changes the address of (public.change_address). `names` are
 * those of the page they change it on. */
export type AddressTarget =
  | {
      level: "association";
      id: number;
      /** Without an Organization, the page is the Association's own. */
      names: { association: string; organization?: string };
    }
  | { level: "organization"; id: number; names: OrganizationNames }
  | { level: "league"; id: number; names: LeagueNames; leagueDate: string };

/** The address name it has now. */
export function addressNameNow(target: AddressTarget): string {
  switch (target.level) {
    case "association":
      return target.names.association;
    case "organization":
      return target.names.organization;
    case "league":
      return target.names.league;
  }
}

/** The whole address an Association, Organization or League has with `name` as
 * its address name. */
export function addressWithName(target: AddressTarget, name: string): string {
  switch (target.level) {
    case "association":
      return associationAddress(name);
    case "organization":
      return organizationAddress({ ...target.names, organization: name });
    case "league":
      return leagueAddress({ ...target.names, league: name });
  }
}

/** The page an Admin changes it on, once it has `name` as its address name. */
export function addressSettingsPage(
  target: AddressTarget,
  name: string,
): string {
  switch (target.level) {
    case "association": {
      const { organization } = target.names;
      const page =
        organization === undefined
          ? associationAddress(name)
          : organizationAddress({ association: name, organization });
      return `${page}?tab=address`;
    }
    case "organization":
      return `${organizationAddress({ ...target.names, organization: name })}?tab=address`;
    case "league":
      return leagueAddress({ ...target.names, league: name }, "results");
  }
}

/** The request header in which proxy.ts passes on the path and query that were
 * asked for, because a page can't see them. */
export const ASKED_PATH_HEADER = "x-asked-path";

/**
 * Where an old address forwards to: the same page below `to` as was asked for
 * below `from`, or `to` itself when `asked` isn't below `from`.
 */
export function forwardedPath(
  asked: string | null,
  from: string,
  to: string,
): string {
  const rest = asked?.startsWith(from) ? asked.slice(from.length) : "";
  return /^[/?]/.test(rest) ? to + rest : to;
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

const DATE_ENDING = /-(\d{4}-\d{2}-\d{2})(?:-\d+)?$/;

/**
 * The date in a League's address name, which private.free_address_name puts
 * after the name and before any counter. Null when there is none.
 */
export function leagueDateIn(league: string): string | null {
  return DATE_ENDING.exec(league)?.[1] ?? null;
}

/** What an Admin can change of a League's address name: all before its date. */
export function leagueNamePart(league: string): string {
  return league.replace(DATE_ENDING, "");
}

/**
 * The address name a League gets from what an Admin types: tidied like a
 * Results slug, with its date at the end. Someone who types a whole address
 * name, date and all, gets that one. Empty when nothing usable is typed.
 * public.change_address repeats the rule (ADR 0004) and decides whether the
 * League can have it.
 */
export function leagueAddressName(typed: string, leagueDate: string): string {
  const tidied = normaliseSlug(typed);
  if (tidied === "" || leagueDateIn(tidied) === leagueDate) return tidied;
  return `${tidied}-${leagueDate}`;
}
