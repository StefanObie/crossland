import { revalidatePath } from "next/cache";

/**
 * Refreshes the Association and Organization pages after a change to what
 * their tabs show. All of them, because some tabs are about the whole
 * Association, and an only Organization's page has those too.
 */
export function organizationPageChanged() {
  revalidatePath("/[association]", "page");
  revalidatePath("/[association]/org/[organization]", "page");
}
