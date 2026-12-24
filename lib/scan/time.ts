/**
 * Formats milliseconds elapsed since heat start into the `mm:SS.ss` text
 * format used for `time_capture.elapsed_time`. Centisecond precision
 * matches storage even though hand-timing accuracy is closer to ~200ms:
 * results use the recorded hundredths (see Points in GLOSSARY.md).
 */
export function formatElapsed(elapsedMs: number): string {
  const totalCs = Math.round(elapsedMs / 10);
  const minutes = Math.floor(totalCs / 6000);
  const seconds = Math.floor((totalCs % 6000) / 100);
  const centis = totalCs % 100;
  return (
    `${String(minutes).padStart(2, "0")}:` +
    `${String(seconds).padStart(2, "0")}.` +
    `${String(centis).padStart(2, "0")}`
  );
}

/**
 * What a time field holds after an edit, as `mm:SS.ss`, or null for no time.
 * The field fills from the back: only its digits count, leading zeros aside,
 * and the first six of those. So a backspace shifts the rest back, a seventh
 * digit is ignored, and a pasted time needs both decimals.
 */
export function timeFromDigits(value: string): string | null {
  const digits = value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 6);
  if (digits === "") return null;
  const padded = digits.padStart(6, "0");
  return `${padded.slice(0, 2)}:${padded.slice(2, 4)}.${padded.slice(4)}`;
}

/**
 * Why a time can't be saved, or null if it can. A time is `mm:SS.ss` with
 * seconds below 60: no clock shows 00:83.45, so it is a typing mistake. No
 * time at all (null) is fine.
 */
export function timeError(time: string | null): string | null {
  if (time === null) return null;
  const match = /^\d{2}:(\d{2})\.\d{2}$/.exec(time);
  if (!match) return "time must be mm:SS.ss";
  return Number(match[1]) < 60 ? null : "seconds must be below 60";
}

/**
 * Next seq for a heat's timer: one past the highest seq captured so far,
 * voided or not — mirrors `nextPosition` (lib/scan/position.ts). A fresh
 * heat starts at 1.
 */
export function nextSeq(seqs: number[]): number {
  if (seqs.length === 0) return 1;
  return Math.max(...seqs) + 1;
}
