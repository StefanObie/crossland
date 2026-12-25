import { createClient } from "@/lib/supabase/server";

/** Who holds the Association Admin Role in an Association. Its Members and
 * Association Admins can read this. */
export async function loadAssociationAdmins(
  associationId: number,
): Promise<{ user_id: string }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("association_admin")
    .select("user_id")
    .eq("association_id", associationId);
  if (error) throw new Error(error.message);
  return data;
}
