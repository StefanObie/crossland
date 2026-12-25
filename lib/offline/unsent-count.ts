import { liveQuery, type Table } from "dexie";

const SHOWS_AFTER_MS = 10_000;
const CHECK_MS = 1000;

/** What every kind of stored row says about being sent. */
export interface SendState {
  /** IndexedDB can't index a boolean. */
  sent: 0 | 1;
  /**
   * When an unsent row began to wait, as Date.now() gives it. Rows stored by
   * an older version of the app have none, and count as waiting for long.
   */
  waitingSince?: number;
}

/**
 * Since when a row waits that is changed now. A row that was already waiting
 * keeps its time.
 */
export function waitingSince(
  stored: SendState | undefined,
): number | undefined {
  return stored?.sent === 0 ? stored.waitingSince : Date.now();
}

/**
 * Counts the rows that the server doesn't have yet. `onChange` gets the number
 * to show, whenever it changes from the 0 it starts at. It stays 0 until
 * something has waited for more than 10 seconds, so that an ordinary press
 * doesn't show. From then on it counts everything that waits, until nothing
 * does.
 */
export function createUnsentCount(tables: Table<SendState, string>[]) {
  return function watchUnsent(onChange: (count: number) => void): () => void {
    let waiting: SendState[] = [];
    let shown = 0;

    function update(): void {
      const now = Date.now();
      const isLate = waiting.some(
        (row) => now - (row.waitingSince ?? 0) > SHOWS_AFTER_MS,
      );
      const count = shown > 0 || isLate ? waiting.length : 0;
      if (count === shown) return;
      shown = count;
      onChange(count);
    }

    // Also hears of what another tab stores or sends. One transaction, so that
    // it never sees half of a change.
    const subscription = liveQuery(() =>
      tables[0].db.transaction("r", tables, () =>
        Promise.all(
          tables.map((table) => table.where("sent").equals(0).toArray()),
        ),
      ),
    ).subscribe((unsent) => {
      waiting = unsent.flat();
      update();
    });
    const interval = setInterval(update, CHECK_MS);

    return () => {
      subscription.unsubscribe();
      clearInterval(interval);
    };
  };
}
