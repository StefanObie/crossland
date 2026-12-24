import Dexie, { type EntityTable } from "dexie";

import { pushRows } from "@/lib/offline/push-rows";
import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";

// association_id, athlete_id and author_id are left out: the database always
// sets them, from the league, the athlete number and the session, so the phone
// never needs to know them.
type PositionCaptureRow = Omit<
  Database["public"]["Tables"]["position_capture"]["Row"],
  "association_id" | "athlete_id" | "author_id"
>;

/** Local mirror of position_capture, plus a sync flag. Never mutate rows
 * other than to flip `synced` or set voided/void_reason — the same
 * never-edit-a-capture invariant that applies server-side (§1) applies here
 * too, since these rows are pushed verbatim. */
export interface LocalPositionCapture extends PositionCaptureRow {
  synced: boolean;
}

// IndexedDB keys can't be booleans, so the indexed sync flag is stored as
// 0/1 on disk (StoredCapture) and converted to/from boolean at the edges.
interface StoredCapture extends Omit<PositionCaptureRow, never> {
  synced: 0 | 1;
}

function toStored(row: LocalPositionCapture): StoredCapture {
  return { ...row, synced: row.synced ? 1 : 0 };
}

function fromStored(row: StoredCapture): LocalPositionCapture {
  return { ...row, synced: row.synced === 1 };
}

class PositionCaptureDB extends Dexie {
  position_captures!: EntityTable<StoredCapture, "id">;

  constructor() {
    super("biathlon-position-capture");
    this.version(1).stores({
      // Compound index for the (league_id, run_heat) scoped queries, plus
      // `synced` for the sync sweep's pending-rows lookup.
      position_captures: "id, [league_id+run_heat], synced",
    });
  }
}

const db = new PositionCaptureDB();

export async function putCapture(row: LocalPositionCapture): Promise<void> {
  await db.position_captures.put(toStored(row));
}

export async function voidCapture(
  id: string,
  voidReason: string,
): Promise<void> {
  await db.position_captures.update(id, {
    voided: true,
    void_reason: voidReason,
    synced: 0,
  });
}

export async function getCapturesForHeat(
  leagueId: number,
  runHeat: number,
): Promise<LocalPositionCapture[]> {
  const rows = await db.position_captures
    .where("[league_id+run_heat]")
    .equals([leagueId, runHeat])
    .toArray();
  return rows.map(fromStored);
}

async function getUnsyncedCaptures(): Promise<LocalPositionCapture[]> {
  const rows = await db.position_captures.where("synced").equals(0).toArray();
  return rows.map(fromStored);
}

let syncing = false;

/**
 * Pushes unsynced rows to Supabase, upserting on `id` (the client-generated
 * ULID) so a retry after a dropped connection can't create a duplicate
 * (§5.8/§6.6). Safe to call repeatedly/concurrently — re-entrant calls are
 * no-ops while a sync is already in flight.
 */
export async function syncPendingCaptures(): Promise<void> {
  if (syncing) return;
  syncing = true;
  try {
    const pending = await getUnsyncedCaptures();
    if (pending.length === 0) return;

    const supabase = createClient();
    const rows: PositionCaptureRow[] = pending.map((row) => ({
      id: row.id,
      league_id: row.league_id,
      run_heat: row.run_heat,
      position: row.position,
      athlete_no: row.athlete_no,
      device_id: row.device_id,
      scanned_at: row.scanned_at,
      voided: row.voided,
      void_reason: row.void_reason,
    }));
    const landed = await pushRows(rows, (batch) =>
      supabase.from("position_capture").upsert(batch),
    );

    // A row voided while the push was in flight (a Skip filled straight
    // after it was captured) must stay unsynced, or its void is never sent.
    await db.transaction("rw", db.position_captures, async () => {
      for (const row of pending.filter((r) => landed.has(r.id))) {
        const current = await db.position_captures.get(row.id);
        if (current?.voided === row.voided) {
          await db.position_captures.update(row.id, { synced: 1 });
        }
      }
    });
  } finally {
    syncing = false;
  }
}

let sweepStarted = false;

/**
 * Starts the background sync sweep: on an interval, and on reconnect/tab
 * foreground, so multiple pending rows batch naturally instead of firing a
 * network call per write (§6.6). Idempotent — safe to call on every mount.
 */
export function startSyncSweep(): () => void {
  void syncPendingCaptures();
  if (sweepStarted) return () => {};
  sweepStarted = true;

  const interval = setInterval(() => void syncPendingCaptures(), 5000);
  const onOnline = () => void syncPendingCaptures();
  const onVisibility = () => {
    if (document.visibilityState === "visible") void syncPendingCaptures();
  };

  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    clearInterval(interval);
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisibility);
    sweepStarted = false;
  };
}
