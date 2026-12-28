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
    { data: memberships, error: membershipsError },
    { data: adminRoles, error: adminRolesError },
  ] = await Promise.all([
    supabase
      .from("organization_member")
      .select("is_admin, organization(association(id, name, address_name))")
      .eq("user_id", userId),
    supabase
      .from("association_admin")
      .select("association(id, name, address_name)")
      .eq("user_id", userId),
  ]);
  if (membershipsError) throw new Error(membershipsError.message);
  if (adminRolesError) throw new Error(adminRolesError.message);
  return associationsOf(memberships, adminRoles);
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
