/** An Association the signed-in user is a Member of. */
export interface MyAssociation {
  id: number;
  name: string;
  isAdmin: boolean;
}

/**
 * The Associations someone's memberships make them a Member of, by name.
 * They are a Member of an Association when they are one of any of its
 * Organizations, and its Admin when they are Admin of any. The rule follows
 * from Member in GLOSSARY.md, and its Admin half only holds until Association
 * Admin is its own Role (#97). private.is_association_member repeats it, and
 * both are tested with the same cases.
 */
export function associationsOf(
  memberships: {
    is_admin: boolean;
    organization: { association: { id: number; name: string } };
  }[],
): MyAssociation[] {
  const associations = new Map<number, MyAssociation>();
  for (const { is_admin, organization } of memberships) {
    const { id, name } = organization.association;
    const isAdmin = is_admin || (associations.get(id)?.isAdmin ?? false);
    associations.set(id, { id, name, isAdmin });
  }
  return [...associations.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}
