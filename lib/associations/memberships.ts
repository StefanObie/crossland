/** An Association the signed-in user is a Member or Association Admin of. */
export interface MyAssociation {
  id: number;
  name: string;
  /** What it is called in an address (ADR 0004). */
  addressName: string;
  /** An Admin of either kind: what an Organization Admin may do, an
   * Association Admin may too. */
  isAdmin: boolean;
  isAssociationAdmin: boolean;
}

type Association = { id: number; name: string; address_name: string };

/**
 * The Associations someone's memberships and Association Admin Roles give
 * them, by name. They are a Member of an Association when they are one of any
 * of its Organizations, and its Admin when they are Admin of any or its
 * Association Admin. An Association Admin needs no membership. The rule
 * follows from Role in GLOSSARY.md. private.is_association_member repeats it,
 * and both are tested with the same cases.
 */
export function associationsOf(
  memberships: {
    is_admin: boolean;
    organization: { association: Association };
  }[],
  associationAdminRoles: { association: Association }[],
): MyAssociation[] {
  const associations = new Map<number, MyAssociation>();
  for (const { association } of associationAdminRoles) {
    const { id, name, address_name } = association;
    associations.set(id, {
      id,
      name,
      addressName: address_name,
      isAdmin: true,
      isAssociationAdmin: true,
    });
  }
  for (const { is_admin, organization } of memberships) {
    const { id, name, address_name } = organization.association;
    const held = associations.get(id);
    associations.set(id, {
      id,
      name,
      addressName: address_name,
      isAdmin: is_admin || (held?.isAdmin ?? false),
      isAssociationAdmin: held?.isAssociationAdmin ?? false,
    });
  }
  return [...associations.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}
