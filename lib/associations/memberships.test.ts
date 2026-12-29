import { expect, test } from "vitest";

import { associationsOf } from "@/lib/associations/memberships";

// The same cases are in organization_member.test.sql, for
// private.is_organization_member.

const high = { id: 9511, name: "Fictional High", address_name: "high" };
const club = { id: 9512, name: "Imaginary Club", address_name: "club" };
const a = {
  id: 951,
  name: "Association A",
  address_name: "association-a",
  organization: [club, high],
};
const b = {
  id: 952,
  name: "Association B",
  address_name: "association-b",
  organization: [
    { id: 9521, name: "Association B", address_name: "association-b" },
  ],
};
const member = (organization_id: number, is_admin = false) => ({
  organization_id,
  is_admin,
});

test("lists Associations and their Organizations by name", () => {
  expect(associationsOf([b, a], [], [])).toMatchObject([
    {
      id: 951,
      name: "Association A",
      addressName: "association-a",
      organizations: [
        {
          id: 9511,
          name: "Fictional High",
          names: { association: "association-a", organization: "high" },
        },
        { id: 9512, name: "Imaginary Club" },
      ],
    },
    { id: 952, organizations: [{ id: 9521 }] },
  ]);
});

test("a Member of one Organization can open that one and not the other", () => {
  const [association] = associationsOf([a], [member(9511)], []);
  expect(association.isAssociationAdmin).toBe(false);
  expect(association.organizations).toMatchObject([
    { id: 9511, canOpen: true, isMember: true, isAdmin: false },
    { id: 9512, canOpen: false, isMember: false, isAdmin: false },
  ]);
});

test("an Admin of one Organization and Member of another is Admin of only the first", () => {
  const memberships = [member(9511, true), member(9512)];
  expect(associationsOf([a], memberships, [])[0].organizations).toMatchObject([
    { id: 9511, canOpen: true, isAdmin: true },
    { id: 9512, canOpen: true, isAdmin: false },
  ]);
});

test("an Association Admin is Admin of every Organization without being a Member", () => {
  const [association] = associationsOf([a], [], [{ association_id: 951 }]);
  expect(association.isAssociationAdmin).toBe(true);
  expect(association.organizations).toMatchObject([
    { id: 9511, canOpen: true, isMember: false, isAdmin: true },
    { id: 9512, canOpen: true, isMember: false, isAdmin: true },
  ]);
});

test("an Association Admin who is an ordinary Member is still Admin", () => {
  const [association] = associationsOf(
    [a],
    [member(9511)],
    [{ association_id: 951 }],
  );
  expect(association.organizations[0]).toMatchObject({
    isMember: true,
    isAdmin: true,
  });
});

test("an Association Admin of one Association gets nothing in another", () => {
  const [, other] = associationsOf(
    [a, b],
    [member(9521)],
    [{ association_id: 951 }],
  );
  expect(other).toMatchObject({
    id: 952,
    isAssociationAdmin: false,
    organizations: [{ isMember: true, isAdmin: false }],
  });
});
