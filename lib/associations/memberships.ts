import type { OrganizationNames } from "@/lib/leagues/address";

/** An Organization of an Association the signed-in user is in. */
export interface MyOrganization {
  id: number;
  name: string;
  /** What it and its Association are called in an address (ADR 0004). */
  names: OrganizationNames;
  isMember: boolean;
  /** An Admin of either kind: what an Organization Admin may do, an
   * Association Admin may too. */
  isAdmin: boolean;
  /** A Member or an Association Admin. Anyone else in the Association sees no
   * more of it than its name. */
  canOpen: boolean;
}

/** An Association the signed-in user is in: Association Admin of it, or a
 * Member of one of its Organizations. */
export interface MyAssociation {
  id: number;
  name: string;
  addressName: string;
  isAssociationAdmin: boolean;
  /** All of them by name, also those the user can't open. */
  organizations: MyOrganization[];
}

type NamedRow = { id: number; name: string; address_name: string };

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name);

/**
 * What someone may do in each Organization of the Associations they are in,
 * from their memberships and Association Admin Roles. The rule follows from
 * Role in GLOSSARY.md. private.is_organization_member repeats it, and both are
 * tested with the same cases. Which Associations someone is in, the database
 * decides.
 */
export function associationsOf(
  associations: (NamedRow & { organization: NamedRow[] })[],
  memberships: { organization_id: number; is_admin: boolean }[],
  associationAdminRoles: { association_id: number }[],
): MyAssociation[] {
  return associations
    .map((association) => {
      const isAssociationAdmin = associationAdminRoles.some(
        (role) => role.association_id === association.id,
      );
      return {
        id: association.id,
        name: association.name,
        addressName: association.address_name,
        isAssociationAdmin,
        organizations: association.organization
          .map((organization) => {
            const membership = memberships.find(
              (m) => m.organization_id === organization.id,
            );
            return {
              id: organization.id,
              name: organization.name,
              names: {
                association: association.address_name,
                organization: organization.address_name,
              },
              isMember: membership !== undefined,
              isAdmin: isAssociationAdmin || (membership?.is_admin ?? false),
              canOpen: isAssociationAdmin || membership !== undefined,
            };
          })
          .sort(byName),
      };
    })
    .sort(byName);
}

/**
 * Whether the Association is a level of its own on screen, with its own page.
 * One with a single Organization shares that one's page and shows only the
 * Association's name (ADR 0004).
 */
export function hasSeveralOrganizations(association: MyAssociation): boolean {
  return association.organizations.length > 1;
}

/** The Organizations of the Association that the user can open, by name. */
export function openableOrganizations(
  association: MyAssociation,
): MyOrganization[] {
  return association.organizations.filter((o) => o.canOpen);
}
