import { revalidatePath } from "next/cache";

/**
 * Refreshes the Organization pages after a change to what their tabs show.
 * All of them, because some tabs are about the whole Association.
 */
export function organizationPageChanged() {
  revalidatePath("/[association]/org/[organization]", "page");
}
