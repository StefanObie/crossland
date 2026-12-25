import type { MyAssociation } from "@/lib/associations/memberships";

export type AssociationTab =
  | "leagues"
  | "members"
  | "team"
  | "admins"
  | "swim"
  | "ages";

/**
 * The tabs of the Association home someone sees, in display order. Like
 * lib/access/roles.ts, it only hides: the database decides what they can do.
 * The source of truth for what each Role covers is Role in GLOSSARY.md, which
 * private.is_association_admin and private.is_association_member enforce, and
 * private.can_manage_members for the Members and Default team tabs.
 */
export function associationTabs({
  isAdmin,
  isAssociationAdmin,
}: Pick<MyAssociation, "isAdmin" | "isAssociationAdmin">): {
  id: AssociationTab;
  label: string;
}[] {
  const tabs: { id: AssociationTab; label: string }[] = [
    { id: "leagues", label: "Leagues" },
  ];
  if (isAdmin) {
    tabs.push(
      { id: "members", label: "Members" },
      { id: "team", label: "Default team" },
    );
  }
  if (isAssociationAdmin) {
    tabs.push(
      { id: "admins", label: "Association admins" },
      { id: "swim", label: "Swim folder" },
      { id: "ages", label: "Ages" },
    );
  }
  return tabs;
}
