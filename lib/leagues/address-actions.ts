"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";

import { safeNextPath } from "@/lib/auth/next-path";
import { addressSettingsPage, type AddressTarget } from "@/lib/leagues/address";
import { createClient } from "@/lib/supabase/server";

export interface ChangeAddressState {
  error?: string;
}

/**
 * Changes an address name, and goes to the same screen at the new address. The
 * database decides who may, and refuses a name that is taken, reserved or
 * badly formed (public.change_address), with messages for the user.
 */
export async function changeAddress(
  target: AddressTarget,
  name: string,
): Promise<ChangeAddressState> {
  const supabase = await createClient();
  const { data: saved, error } = await supabase.rpc("change_address", {
    level: target.level,
    target_id: target.id,
    new_address_name: name,
  });
  if (error) return { error: error.message };

  // Every link below the old address, and the header's.
  revalidatePath("/", "layout");
  // Replaces the old address, so Back doesn't lead to it.
  redirect(
    safeNextPath(addressSettingsPage(target, saved)) ?? "/associations",
    RedirectType.replace,
  );
}
