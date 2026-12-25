import { liveQuery, type Table } from "dexie";

import type { SendState } from "@/lib/offline/send-state";

const SHOWS_AFTER_MS = 10_000;
const CHECK_MS = 1000;

/**
 * Counts the rows that the server doesn't have yet. `onChange` gets the number
 * to show once the phone's storage has been read, and again whenever it
 * changes. It is 0 until something has waited for more than 10 seconds, so
 * that an ordinary press doesn't show. From then on it counts everything that
 * waits, until nothing does.
 */
export function createUnsentCount(tables: Table<SendState, string>[]) {
  return function watchUnsent(onChange: (count: number) => void): () => void {
    // Both undefined until the phone's storage has been read.
    let waiting: SendState[] | undefined;
    let shown: number | undefined;

    function update(): void {
      if (!waiting) return;
      const now = Date.now();
      const isLate = waiting.some(
        (row) => now - (row.waitingSince ?? 0) > SHOWS_AFTER_MS,
      );
      const count = shown || isLate ? waiting.length : 0;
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
