"use server";

import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

export interface CreateAssociationState {
  error?: string;
}

/**
 * Creates an Association, with one Organization of the same name and the
 * signed-in user as its only Admin (#30), then shows them its home.
 */
export async function createAssociation(
  _prevState: CreateAssociationState,
  formData: FormData,
): Promise<CreateAssociationState> {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    return { error: "Association name is required." };
  }

  const supabase = await createClient();
  const { data: associationId, error } = await supabase.rpc(
    "create_association",
    { association_name: name },
  );

  if (error || associationId === null) {
    return { error: error?.message ?? "Failed to create association." };
  }

  redirect(`/associations/${associationId}`);
}
