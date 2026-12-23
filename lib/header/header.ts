export interface HeaderAssociation {
  id: number;
  name: string;
  isAdmin: boolean;
}

export interface HeaderLeague {
  id: number;
  name: string;
  leagueDate: string;
  associationId: number;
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
  remembered: number | null;
}): HeaderModel {
  if (pathname === "/associations/new") {
    return {
      association: { kind: "text", label: "New association" },
      league: null,
    };
  }

  const match = pathname.match(
    /^\/associations\/(\d+)(?:\/leagues\/(\d+))?(?:\/|$)/,
  );
  const associationId = match ? Number(match[1]) : remembered;
  const association = associations.find((a) => a.id === associationId);

  if (!association) {
    return {
      association: { kind: "switcher", label: SELECT_ASSOCIATION },
      league: null,
    };
  }

  const current = match?.[2]
    ? leagues.find(
        (l) => l.id === Number(match[2]) && l.associationId === association.id,
      )
    : undefined;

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
