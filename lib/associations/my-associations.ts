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

  const { data: memberships, error } = await supabase
    .from("organization_member")
    .select("is_admin, organization(association(id, name))")
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return associationsOf(memberships);
});
