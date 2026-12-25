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
 * The state of a row that has something new to send. If the `stored` row was
 * already waiting, it has waited since then.
 */
export function unsent(stored?: SendState): SendState {
  const waitingSince = stored?.sent === 0 ? stored.waitingSince : Date.now();
  return { sent: 0, waitingSince };
}
