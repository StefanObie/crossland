import { expect, test } from "vitest";

import { associationsOf } from "@/lib/associations/memberships";

// The first three cases are also in organization_member.test.sql, for
// private.is_association_member.

const a = { id: 951, name: "Association A" };
const b = { id: 952, name: "Association B" };

test("a Member of an Organization is a Member of its Association", () => {
  expect(
    associationsOf([{ is_admin: false, organization: { association: a } }]),
  ).toEqual([{ id: 951, name: "Association A", isAdmin: false }]);
});

test("an Admin of one of its Organizations is Admin of the Association, whichever comes first", () => {
  const admin = { is_admin: true, organization: { association: a } };
  const member = { is_admin: false, organization: { association: a } };
  const expected = [{ id: 951, name: "Association A", isAdmin: true }];

  expect(associationsOf([admin, member])).toEqual(expected);
  expect(associationsOf([member, admin])).toEqual(expected);
});

test("being Admin of one Association says nothing about another, and they are sorted by name", () => {
  expect(
    associationsOf([
      { is_admin: false, organization: { association: b } },
      { is_admin: true, organization: { association: a } },
    ]),
  ).toEqual([
    { id: 951, name: "Association A", isAdmin: true },
    { id: 952, name: "Association B", isAdmin: false },
  ]);
});
