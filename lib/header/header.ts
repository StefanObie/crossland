import { readAddress, type LeagueNames } from "@/lib/leagues/address";

export interface HeaderAssociation {
  id: number;
  name: string;
  addressName: string;
  isAdmin: boolean;
}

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
    associationId: number;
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

const SELECT_ASSOCIATION = "Select association";

/**
 * What the header shows for a page. Inside an Association it's that
 * Association; on Profile and pending-invitation it's the remembered one,
 * or "Select association"; on new-association it's plain text.
 */
export function headerModel({
  pathname,
  associations,
  leagues,
  remembered,
}: {
  pathname: string;
  associations: HeaderAssociation[];
  leagues: HeaderLeague[];
  /** The remembered Association's address name. */
  remembered: string | null;
}): HeaderModel {
  if (pathname === "/associations/new") {
    return {
      association: { kind: "text", label: "New association" },
      league: null,
    };
  }

  const address = readAddress(pathname);
  const addressName = address ? address.association : remembered;
  const association = associations.find((a) => a.addressName === addressName);

  if (!association) {
    return {
      association: { kind: "switcher", label: SELECT_ASSOCIATION },
      league: null,
    };
  }

  const current = openLeague(pathname, leagues);

  return {
    association: { kind: "switcher", label: association.name },
    league: current
      ? {
          label: current.name,
          associationId: association.id,
          canCreate: association.isAdmin,
          options: leagues
            .filter((l) => l.associationId === association.id)
            .sort((a, b) => b.leagueDate.localeCompare(a.leagueDate)),
        }
      : null,
  };
}
