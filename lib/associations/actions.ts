"use server";

import { redirect } from "next/navigation";

import { isSport } from "@/lib/associations/sport";
import { associationAddress } from "@/lib/leagues/address";
import { createClient } from "@/lib/supabase/server";

export interface CreateAssociationState {
  /** What to say at each field that is missing. */
  fieldErrors?: { name?: string; sport?: string; responsibility?: string };
  error?: string;
}

/**
 * Creates an Association, with one Organization of the same name and the
 * signed-in user as its only Association Admin and Organization Admin (#30,
 * #97), then shows them its home. They choose
 * its Sport and accept responsibility for its athletes' personal information.
 */
export async function createAssociation(
  _prevState: CreateAssociationState,
  formData: FormData,
): Promise<CreateAssociationState> {
  const name = String(formData.get("name") ?? "").trim();
  const sport = formData.get("sport");
  const responsible = formData.has("responsibility");
  // The rule is create_association's, in supabase/schemas/. Checking it
  // here too says everything that is missing at once, next to its field.
  if (!name || !isSport(sport) || !responsible) {
    return {
      fieldErrors: {
        name: name ? undefined : "Enter a name for the association.",
        sport: isSport(sport) ? undefined : "Choose a sport.",
        responsibility: responsible
          ? undefined
          : "Tick this box to create the association.",
      },
    };
  }

  const supabase = await createClient();
  const { data: associationId, error } = await supabase.rpc(
    "create_association",
    {
      association_name: name,
      association_sport: sport,
      responsibility_accepted: responsible,
    },
  );

  if (error || associationId === null) {
    return { error: error?.message ?? "Failed to create association." };
  }

  // The database makes the name its address uses.
  const { data: association, error: associationError } = await supabase
    .from("association")
    .select("address_name")
    .eq("id", associationId)
    .single();
  // It exists by now, so don't offer to create it again.
  if (associationError) redirect("/associations");
  redirect(associationAddress(association.address_name));
}
