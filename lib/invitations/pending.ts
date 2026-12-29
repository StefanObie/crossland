import { createClient } from "@/lib/supabase/server";

/** The pending Invitations to an Organization, or to be Association Admin of an
 * Association, latest first. */
export async function pendingInvitations(
  to: "organization_id" | "association_id",
  id: number,
) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("invitation")
    .select(
      "id, email, role, as_first_admin, league_id, expires_at, invited_by_email",
    )
    .eq(to, id)
    .is("accepted_at", null)
    .is("cancelled_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data.map((invitation) => ({
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    asFirstAdmin: invitation.as_first_admin,
    leagueId: invitation.league_id,
    expiresOn: expiryDate(invitation.expires_at),
    sentBy: invitation.invited_by_email,
  }));
}

/** An Organization that has no Admin yet, with the open Invitation for its
 * first one, if any. */
export interface WaitingOrganization {
  id: number;
  invitation: { email: string; expiresOn: string; hasExpired: boolean } | null;
}

/**
 * The Organizations of an Association that still wait for their first Admin.
 * Only an Association Admin can read whether one does. invite_first_admin in
 * supabase/schemas/ decides whether they may still invite one (Invitation in
 * GLOSSARY.md).
 */
export async function organizationsWithoutAdmin(
  associationId: number,
): Promise<WaitingOrganization[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organization")
    .select("id, organization_member(user_id), invitation(email, expires_at)")
    .eq("association_id", associationId)
    .eq("organization_member.is_admin", true)
    .eq("invitation.as_first_admin", true)
    .is("invitation.accepted_at", null)
    .is("invitation.cancelled_at", null);
  if (error) throw new Error(error.message);
  return data
    .filter((organization) => organization.organization_member.length === 0)
    .map(({ id, invitation: [open] }) => ({
      id,
      invitation: open
        ? {
            email: open.email,
            expiresOn: expiryDate(open.expires_at),
            hasExpired: new Date(open.expires_at) <= new Date(),
          }
        : null,
    }));
}

function expiryDate(expiresAt: string): string {
  return new Date(expiresAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
