import {
  hasSeveralOrganizations,
  type MyAssociation,
  type MyOrganization,
} from "@/lib/associations/memberships";

export interface Tab<Id extends string> {
  id: Id;
  label: string;
}

export type OrganizationTab = "leagues" | "members" | "team" | "address";
export type AssociationTab =
  | "overview"
  | "admins"
  | "swim"
  | "ages"
  | "address";

/** What only an Association Admin sees, besides the Association's address. */
const ASSOCIATION_ADMIN_TABS: Tab<"admins" | "swim" | "ages">[] = [
  { id: "admins", label: "Association admins" },
  { id: "swim", label: "Swim folder" },
  { id: "ages", label: "Ages" },
];

/**
 * The tabs of an Organization's page someone sees, in display order. The page
 * of an only Organization is its Association's page too, so it has the tabs of
 * both, and its Address tab has the Association's address as well, for
 * Association Admins only.
 *
 * Like lib/access/roles.ts, it only hides: the database decides what they can
 * do. The source of truth for what each Role covers is Role in GLOSSARY.md,
 * which private.can_manage_members enforces for Members and Default team.
 */
export function organizationTabs(
  association: MyAssociation,
  { isAdmin }: Pick<MyOrganization, "isAdmin">,
): Tab<OrganizationTab | AssociationTab>[] {
  const tabs: Tab<OrganizationTab | AssociationTab>[] = [
    { id: "leagues", label: "Leagues" },
  ];
  if (isAdmin) {
    tabs.push(
      { id: "members", label: "Members" },
      { id: "team", label: "Default team" },
      { id: "address", label: "Address" },
    );
  }
  if (association.isAssociationAdmin && !hasSeveralOrganizations(association)) {
    tabs.push(...ASSOCIATION_ADMIN_TABS);
  }
  return tabs;
}

/** The tabs of the page an Association with several Organizations has, as
 * above. private.is_association_admin enforces them. */
export function associationTabs({
  isAssociationAdmin,
}: Pick<MyAssociation, "isAssociationAdmin">): Tab<AssociationTab>[] {
  const tabs: Tab<AssociationTab>[] = [{ id: "overview", label: "Overview" }];
  if (isAssociationAdmin) {
    tabs.push(...ASSOCIATION_ADMIN_TABS, { id: "address", label: "Address" });
  }
  return tabs;
}

/** The tab a page's `?tab=` asks for, or the first when the user may not see
 * that one or none is asked for. */
export function requestedTab<Id extends string>(
  tabs: Tab<Id>[],
  asked: string | string[] | undefined,
): Id {
  const id = Array.isArray(asked) ? asked[0] : asked;
  return (tabs.find((tab) => tab.id === id) ?? tabs[0]).id;
}
