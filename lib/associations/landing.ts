/** The cookie that remembers the last Association the user visited. */
export const ASSOCIATION_COOKIE = "association";

/** The remembered Association id from the cookie's value, or null if there isn't a usable one. */
export function rememberedAssociationId(
  value: string | undefined,
): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Where bare `/associations` and `/leagues` land: the remembered
 * Association if the user is still a Member of it, otherwise their only
 * Association, otherwise the picker.
 */
export function resolveLanding(
  associationIds: number[],
  remembered: number | null,
): number | "picker" {
  if (remembered !== null && associationIds.includes(remembered)) {
    return remembered;
  }
  return associationIds.length === 1 ? associationIds[0] : "picker";
}
