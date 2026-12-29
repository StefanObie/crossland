import { organizationCookie, type Landing } from "@/lib/associations/landing";
import {
  hasSeveralOrganizations,
  type MyAssociation,
  type MyOrganization,
} from "@/lib/associations/memberships";
import {
  associationAddress,
  readAddress,
  type LeagueNames,
} from "@/lib/leagues/address";

export interface HeaderLeague {
  id: number;
  name: string;
  leagueDate: string;
  associationId: number;
  names: LeagueNames;
}

export interface HeaderModel {
  /** "text" is the plain, non-interactive label shown while creating one. */
  association: { kind: "switcher" | "text"; label: string };
  /** Only inside a League. */
  league: {
    label: string;
    options: HeaderLeague[];
    canCreate: boolean;
  } | null;
}

/** The League whose pages `pathname` is one of, if it is among `leagues`. */
export function openLeague(
  pathname: string,
  leagues: HeaderLeague[],
): HeaderLeague | undefined {
  const address = readAddress(pathname);
  return leagues.find(
    ({ names }) =>
      names.association === address?.association &&
      names.organization === address.organization &&
      names.league === address.league,
  );
}

/** What a page is in. */
export interface OpenPlace {
  association: MyAssociation;
  /** An only Organization is open on every page of its Association. With
   * several, null when none is open or the user can't open it. */
  organization: MyOrganization | null;
}

/**
 * The Association and Organization a page is in. On a page that is in neither,
 * like Profile, they are the remembered ones. Null when the user isn't in that
 * Association or none is remembered.
 */
export function openPlace(
  pathname: string,
  associations: MyAssociation[],
  remembered: Landing | null,
): OpenPlace | null {
  const names =
    readAddress(pathname) ??
    associationPage(pathname, associations) ??
    remembered;
  const association = associations.find(
    (a) => a.addressName === names?.association,
  );
  if (!association) return null;
  const organization = hasSeveralOrganizations(association)
    ? association.organizations.find(
        (o) => o.canOpen && o.names.organization === names?.organization,
      )
    : association.organizations[0];
  return { association, organization: organization ?? null };
}

/** An Association's own page, which looks like any other top-level page. */
function associationPage(
  pathname: string,
  associations: MyAssociation[],
): Landing | null {
  const found = associations.find(
    (a) => associationAddress(a.addressName) === pathname,
  );
  return found ? { association: found.addressName, organization: null } : null;
}

/** The Organization a page is in, as the cookie that remembers the last visit
 * holds it. Null when it is in none, or in one the user can't open. */
export function visitedOrganization(
  pathname: string,
  associations: MyAssociation[],
): string | null {
  const organization = openPlace(pathname, associations, null)?.organization;
  return organization ? organizationCookie(organization.names) : null;
}

/** What the screen calls a place: an only Organization goes by its
 * Association's name. */
export function placeName({ association, organization }: OpenPlace): string {
  return organization && hasSeveralOrganizations(association)
    ? organization.name
    : association.name;
}

/** The Leagues of the open Organization, or of the whole Association when none
 * is open, newest first. */
export function leaguesIn(
  { association, organization }: OpenPlace,
  leagues: HeaderLeague[],
): HeaderLeague[] {
  return leagues
    .filter(
      (l) =>
        l.associationId === association.id &&
        (organization === null ||
          l.names.organization === organization.names.organization),
    )
    .sort((a, b) => b.leagueDate.localeCompare(a.leagueDate));
}

const SELECT_ASSOCIATION = "Select association";

/**
 * What the header shows for a page: the open Organization, or the Association
 * when it has only one or none is open. On Profile and pending-invitation it's
 * the remembered one, or "Select association"; on new-association it's plain
 * text.
 */
export function headerModel({
  pathname,
  associations,
  leagues,
  remembered,
}: {
  pathname: string;
  associations: MyAssociation[];
  leagues: HeaderLeague[];
  remembered: Landing | null;
}): HeaderModel {
  if (pathname === "/associations/new") {
    return {
      association: { kind: "text", label: "New association" },
      league: null,
    };
  }

  const place = openPlace(pathname, associations, remembered);
  if (!place) {
    return {
      association: { kind: "switcher", label: SELECT_ASSOCIATION },
      league: null,
    };
  }

  const options = leaguesIn(place, leagues);
  const current = openLeague(pathname, options);

  return {
    association: { kind: "switcher", label: placeName(place) },
    league: current
      ? {
          label: current.name,
          canCreate: place.organization?.isAdmin ?? false,
          options,
        }
      : null,
  };
}
