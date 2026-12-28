"use server";

import { redirect } from "next/navigation";

import { LAST_ASSOCIATION_ADMIN } from "@/lib/associations/last-association-admin";
import { organizationPageChanged } from "@/lib/associations/organization-page";
import { createClient } from "@/lib/supabase/server";

/**
 * Takes the Association Admin Role from someone, who keeps their memberships.
 * The database checks the caller is an Association Admin, refuses to remove
 * the last one, and writes the change to the audit log. Someone who removes
 * themselves may no longer see the Association, so they go to `/associations`,
 * which picks where they land.
 */
export async function removeAssociationAdmin(
  associationId: number,
  userId: string,
): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const { error } = await supabase.rpc("remove_association_admin", {
    target_association_id: associationId,
    removed_user_id: userId,
  });
  if (error) {
    return {
      error: error.code === "23514" ? LAST_ASSOCIATION_ADMIN : error.message,
    };
  }

  organizationPageChanged();
  if (claims?.claims.sub === userId) redirect("/associations");
  return {};
}
