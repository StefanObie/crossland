import { expect, test } from "vitest";

import {
  associationTabs,
  organizationTabs,
  requestedTab,
} from "@/lib/associations/tabs";
import { anAssociation, type Held } from "@/lib/associations/testing";

type Role = Held["held"] | "Association Admin";

/** An Association with an Organization for each of `held`. */
const association = (role: Role, organizations: number) =>
  anAssociation(
    {
      id: 1,
      name: "Fictional North",
      addressName: "north",
      organizations: Array.from({ length: organizations }, (_, index) => ({
        id: index + 1,
        name: `Organization ${index + 1}`,
        addressName: `organization-${index + 1}`,
        held: role === "Association Admin" ? "nothing" : role,
      })),
    },
    role === "Association Admin",
  );
const onOrganization = (role: Role, organizations: number) => {
  const it = association(role, organizations);
  return organizationTabs(it, it.organizations[0]).map((tab) => tab.label);
};
const onAssociation = (role: Role) =>
  associationTabs(association(role, 2)).map((tab) => tab.label);

test("a Member who is no Admin only sees Leagues", () => {
  expect(onOrganization("member", 1)).toEqual(["Leagues"]);
  expect(onOrganization("member", 2)).toEqual(["Leagues"]);
});

test("an Organization Admin sees the tabs that belong to the Organization", () => {
  const tabs = ["Leagues", "Members", "Default team", "Address"];
  expect(onOrganization("admin", 1)).toEqual(tabs);
  expect(onOrganization("admin", 2)).toEqual(tabs);
});

test("an Association Admin sees every tab on the page of an only Organization", () => {
  expect(onOrganization("Association Admin", 1)).toEqual([
    "Leagues",
    "Members",
    "Default team",
    "Address",
    "Association admins",
    "Swim folder",
    "Ages",
  ]);
});

test("with several Organizations, an Association Admin sees each tab on the page of its level", () => {
  expect(onOrganization("Association Admin", 2)).toEqual([
    "Leagues",
    "Members",
    "Default team",
    "Address",
  ]);
  expect(onAssociation("Association Admin")).toEqual([
    "Overview",
    "Association admins",
    "Swim folder",
    "Ages",
    "Address",
  ]);
});

test("everyone else only sees the Overview of the Association", () => {
  expect(onAssociation("admin")).toEqual(["Overview"]);
  expect(onAssociation("member")).toEqual(["Overview"]);
});

test("a tab the user may not see falls back to the first", () => {
  const member = associationTabs(association("member", 2));
  const admin = associationTabs(association("Association Admin", 2));
  expect(requestedTab(admin, "swim")).toBe("swim");
  expect(requestedTab(admin, ["ages", "swim"])).toBe("ages");
  expect(requestedTab(member, "swim")).toBe("overview");
  expect(requestedTab(admin, "members")).toBe("overview");
  expect(requestedTab(admin, undefined)).toBe("overview");
});
