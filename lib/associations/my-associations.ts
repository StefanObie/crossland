import { cache } from "react";

import {
  associationsOf,
  type MyAssociation,
} from "@/lib/associations/memberships";
import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in user's Associations, or none when signed out. RLS remains
 * the access boundary. Cached per request, so the navigation, layout and page
 * share one lookup.
 */
export const getMyAssociations = cache(async (): Promise<MyAssociation[]> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return [];

  const [
    // RLS shows someone only the Associations they are in, with all of their
    // Organizations.
    { data: associations, error: associationsError },
    { data: memberships, error: membershipsError },
    { data: adminRoles, error: adminRolesError },
  ] = await Promise.all([
    supabase
      .from("association")
      .select("id, name, address_name, organization(id, name, address_name)"),
    supabase
      .from("organization_member")
      .select("organization_id, is_admin")
      .eq("user_id", userId),
    supabase
      .from("association_admin")
      .select("association_id")
      .eq("user_id", userId),
  ]);
  if (associationsError) throw new Error(associationsError.message);
  if (membershipsError) throw new Error(membershipsError.message);
  if (adminRolesError) throw new Error(adminRolesError.message);
  return associationsOf(associations, memberships, adminRoles);
});

/** Whether the signed-in user is an Association Admin of the Association, for
 * the server actions only that Role may use. */
export async function isAssociationAdmin(
  associationId: number,
): Promise<boolean> {
  const associations = await getMyAssociations();
  return (
    associations.find((a) => a.id === associationId)?.isAssociationAdmin ??
    false
  );
}
