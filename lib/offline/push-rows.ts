/**
 * Whether the database refused a row, going by Postgres's error code: RLS
 * raises 42501, and codes starting with 23 are broken constraints, such as an
 * athlete who no longer exists.
 */
function isRefused(code: string): boolean {
  return code === "42501" || code.startsWith("23");
}

/**
 * Pushes the phone's unsent rows of one kind in one batch and returns the ids that
 * landed. If the database refuses the batch, the rows go again one at a
 * time, so that one refused row doesn't hold back the others. A capture its
 * author made after leaving the League team is refused, for example (#36). A
 * batch that fails for any other reason (offline, say) lands nothing and
 * isn't retried here — the next send takes it again.
 */
export async function pushRows<Row extends { id: string }>(
  rows: Row[],
  upsert: (rows: Row[]) => PromiseLike<{ error: { code: string } | null }>,
): Promise<Set<string>> {
  const { error } = await upsert(rows);
  if (!error) return new Set(rows.map((r) => r.id));
  if (!isRefused(error.code) || rows.length === 1) return new Set();

  const landed = new Set<string>();
  for (const row of rows) {
    const { error } = await upsert([row]);
    if (!error) landed.add(row.id);
  }
  return landed;
}
