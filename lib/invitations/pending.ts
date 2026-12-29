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
    .select("id, email, role, league_id, expires_at, invited_by_email")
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
    leagueId: invitation.league_id,
    expiresOn: new Date(invitation.expires_at).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }),
    sentBy: invitation.invited_by_email,
  }));
}
