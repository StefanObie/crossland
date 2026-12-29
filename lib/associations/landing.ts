import type { MyAssociation } from "@/lib/associations/memberships";
import {
  associationAddress,
  organizationAddress,
  type OrganizationNames,
} from "@/lib/leagues/address";

/** The cookie that holds the Organization visited last, as organizationCookie
 * writes it. */
export const ORGANIZATION_COOKIE = "organization";

export function organizationCookie({
  association,
  organization,
}: OrganizationNames): string {
  return `${association}/${organization}`;
}

/** An Organization, or an Association itself, by their address names. */
export interface Landing {
  association: string;
  organization: string | null;
}

/**
 * Where signing in and bare `/associations` and `/leagues` land: the
 * remembered Organization if the user can still open it, otherwise the only
 * one they are a Member of, otherwise null, to let them choose. An Association
 * whose Admin is a Member of none of its Organizations counts as one of its own.
 */
export function resolveLanding(
  associations: MyAssociation[],
  remembered: string | undefined,
): Landing | null {
  const openable = associations.flatMap(({ addressName, organizations }) =>
    organizations
      .filter((o) => o.canOpen)
      .map((o) => ({ association: addressName, organization: o.addressName })),
  );
  const last = openable.find((o) => organizationCookie(o) === remembered);
  if (last) return last;

  const own = associations.flatMap(({ addressName, organizations }) => {
    const joined: Landing[] = organizations
      .filter((o) => o.isMember)
      .map((o) => ({ association: addressName, organization: o.addressName }));
    return joined.length > 0
      ? joined
      : [{ association: addressName, organization: null }];
  });
  return own.length === 1 ? own[0] : null;
}

/** The page of a landing. Without one, it is Profile, which lists every
 * Organization the user can open. */
export function landingAddress(landing: Landing | null): string {
  if (!landing) return "/profile";
  const { association, organization } = landing;
  return organization === null
    ? associationAddress(association)
    : organizationAddress({ association, organization });
}
