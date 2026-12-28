import { expect, test } from "vitest";

import { associationsOf } from "@/lib/associations/memberships";

// The first three cases are also in organization_member.test.sql, and the ones
// about an Association Admin in association_admin.test.sql, for
// private.is_association_member.

const a = {
  id: 951,
  name: "Association A",
  address_name: "association-a",
};
const b = {
  id: 952,
  name: "Association B",
  address_name: "association-b",
};

test("a Member of an Organization is a Member of its Association", () => {
  expect(
    associationsOf([{ is_admin: false, organization: { association: a } }], []),
  ).toEqual([
    {
      id: 951,
      name: "Association A",
      addressName: "association-a",
      isAdmin: false,
      isAssociationAdmin: false,
    },
  ]);
});

test("an Admin of one of its Organizations is Admin of the Association, whichever comes first", () => {
  const admin = { is_admin: true, organization: { association: a } };
  const member = { is_admin: false, organization: { association: a } };
  const expected = [
    {
      id: 951,
      name: "Association A",
      addressName: "association-a",
      isAdmin: true,
      isAssociationAdmin: false,
    },
  ];

  expect(associationsOf([admin, member], [])).toEqual(expected);
  expect(associationsOf([member, admin], [])).toEqual(expected);
});

test("being Admin of one Association says nothing about another, and they are sorted by name", () => {
  expect(
    associationsOf(
      [
        { is_admin: false, organization: { association: b } },
        { is_admin: true, organization: { association: a } },
      ],
      [],
    ),
  ).toMatchObject([
    { id: 951, isAdmin: true },
    { id: 952, isAdmin: false },
  ]);
});

test("an Association Admin is Admin of it without being a Member", () => {
  expect(associationsOf([], [{ association: a }])).toEqual([
    {
      id: 951,
      name: "Association A",
      addressName: "association-a",
      isAdmin: true,
      isAssociationAdmin: true,
    },
  ]);
});

test("an Association Admin who is an ordinary Member is still Admin", () => {
  expect(
    associationsOf(
      [{ is_admin: false, organization: { association: a } }],
      [{ association: a }],
    ),
  ).toMatchObject([{ id: 951, isAdmin: true, isAssociationAdmin: true }]);
});

test("an Association Admin of one Association gets nothing in another", () => {
  expect(
    associationsOf(
      [{ is_admin: false, organization: { association: b } }],
      [{ association: a }],
    ),
  ).toMatchObject([
    { id: 951, isAssociationAdmin: true },
    { id: 952, isAdmin: false, isAssociationAdmin: false },
  ]);
});
