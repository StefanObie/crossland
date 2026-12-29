import { expect, test } from "vitest";

import { associationTabs } from "@/lib/associations/tabs";

const labels = (held: { isAdmin: boolean; isAssociationAdmin: boolean }) =>
  associationTabs(held).map((tab) => tab.label);

test("a Member who is no Admin only sees Leagues", () => {
  expect(labels({ isAdmin: false, isAssociationAdmin: false })).toEqual([
    "Leagues",
  ]);
});

test("an Organization Admin doesn't see the Association admins, Swim folder or Ages tab", () => {
  expect(labels({ isAdmin: true, isAssociationAdmin: false })).toEqual([
    "Leagues",
    "Members",
    "Default team",
    "Address",
  ]);
});

test("an Association Admin sees every tab", () => {
  expect(labels({ isAdmin: true, isAssociationAdmin: true })).toEqual([
    "Leagues",
    "Members",
    "Default team",
    "Address",
    "Association admins",
    "Swim folder",
    "Ages",
  ]);
});
