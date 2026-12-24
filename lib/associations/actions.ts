"use server";

import { redirect } from "next/navigation";

import { isSport } from "@/lib/associations/sport";
import { createClient } from "@/lib/supabase/server";

export interface CreateAssociationState {
  /** What is missing, by the field it belongs to. */
  missing?: { name?: string; sport?: string; responsibility?: string };
  error?: string;
}

/**
 * Creates an Association, with one Organization of the same name and the
 * signed-in user as its only Admin (#30), then shows them its home. They choose
 * its Sport and accept responsibility for its athletes' personal information.
 */
export async function createAssociation(
  _prevState: CreateAssociationState,
  formData: FormData,
): Promise<CreateAssociationState> {
  const name = String(formData.get("name") ?? "").trim();
  const sport = formData.get("sport");
  const responsible = formData.has("responsibility");
  if (!name || !isSport(sport) || !responsible) {
    return {
      missing: {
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

  redirect(`/associations/${associationId}`);
}
