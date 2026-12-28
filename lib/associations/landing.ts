/** The cookie that holds the address name of the last Association visited. */
export const ASSOCIATION_COOKIE = "association";

/**
 * Where bare `/associations` and `/leagues` land, given the address names of
 * the user's Associations: the remembered one if it is still among them,
 * otherwise the only one, otherwise null, to let them choose.
 */
export function resolveLanding(
  associations: string[],
  remembered: string | undefined,
): string | null {
  if (remembered !== undefined && associations.includes(remembered)) {
    return remembered;
  }
  return associations.length === 1 ? associations[0] : null;
}
