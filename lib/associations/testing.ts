import {
  associationsOf,
  type MyAssociation,
} from "@/lib/associations/memberships";

/** What a test says someone holds in one Organization. */
export interface Held {
  id: number;
  name: string;
  addressName: string;
  held: "admin" | "member" | "nothing";
}

/** For tests: an Association, as someone who holds these Roles in it has it. */
export function anAssociation(
  {
    organizations,
    addressName,
    ...association
  }: { id: number; name: string; addressName: string; organizations: Held[] },
  isAssociationAdmin = false,
): MyAssociation {
  return associationsOf(
    [
      {
        ...association,
        address_name: addressName,
        organization: organizations.map((o) => ({
          id: o.id,
          name: o.name,
          address_name: o.addressName,
        })),
      },
    ],
    organizations
      .filter((o) => o.held !== "nothing")
      .map((o) => ({ organization_id: o.id, is_admin: o.held === "admin" })),
    isAssociationAdmin ? [{ association_id: association.id }] : [],
  )[0];
}
