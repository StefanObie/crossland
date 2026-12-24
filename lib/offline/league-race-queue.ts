import Dexie, { type EntityTable } from "dexie";

import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";

// Only the timer's own columns. Whether the heat is closed lives on the same
// row but is written by reconciliation, never queued from a phone — see
// heat-closed-store for how phones keep it.
type LeagueRaceRow = Pick<
  Database["public"]["Tables"]["league_race"]["Row"],
  "league_id" | "run_heat" | "started_at" | "device_id"
>;

/**
 * One row per heat (league_id, run_heat): the clock anchor every
 * time_capture.elapsed_time in that heat is measured against. Not a capture:
 * it's upserted, never voided. It holds what the Timekeeper did last on this
 * phone:
 *
 * - `pendingDelete`: a Reset that hasn't been sent. `started_at` is the start
 *   it clears, and no longer counts.
 * - `deleteFirst`: a start made after such a Reset. The server's start has to
 *   go first, because an upsert never replaces one. Rows stored before this
 *   field existed lack it, which means 0.
 *
 * IndexedDB keys can't be booleans, so the flags are stored as 0/1, the same
 * convention as the capture queues.
 */
interface StoredLeagueRace extends LeagueRaceRow {
  id: string;
  synced: 0 | 1;
  pendingDelete: 0 | 1;
  deleteFirst?: 0 | 1;
}

function toId(leagueId: number, runHeat: number): string {
  return `${leagueId}:${runHeat}`;
}

class LeagueRaceDB extends Dexie {
  league_races!: EntityTable<StoredLeagueRace, "id">;

  constructor() {
    super("biathlon-league-race");
    this.version(1).stores({
      league_races: "id, synced",
    });
    this.version(2).stores({
      league_races: "id, synced, pendingDelete",
    });
  }
}

const db = new LeagueRaceDB();

/**
 * When the heat started, or null when it hasn't. What this phone has stored
 * wins, and otherwise the start that came with the page is stored and used.
 * Doesn't wait for the network: refreshLeagueRaceStart then checks the result.
 */
export async function loadLeagueRaceStart(
  leagueId: number,
  runHeat: number,
  server: Pick<LeagueRaceRow, "started_at" | "device_id"> | null,
): Promise<string | null> {
  const id = toId(leagueId, runHeat);
  return db.transaction("rw", db.league_races, async () => {
    const local = await db.league_races.get(id);
    if (local) return shownStart(local);
    if (!server) return null;
    await db.league_races.put({
      id,
      league_id: leagueId,
      run_heat: runHeat,
      started_at: server.started_at,
      device_id: server.device_id,
      synced: 1,
      pendingDelete: 0,
    });
    return server.started_at;
  });
}

/**
 * When the heat started according to the server, for a phone with no change
 * of its own left to send. What it has stored is only a copy by then, and out
 * of date if another phone reset or started the heat. Without an answer from
 * the server, the stored start stays.
 */
export async function refreshLeagueRaceStart(
  leagueId: number,
  runHeat: number,
): Promise<string | null> {
  const id = toId(leagueId, runHeat);
  const before = await db.league_races.get(id);
  if (before?.synced === 0) return shownStart(before);

  const { data, error } = await createClient()
    .from("league_race")
    .select("league_id, run_heat, started_at, device_id")
    .eq("league_id", leagueId)
    .eq("run_heat", runHeat)
    .maybeSingle();

  return db.transaction("rw", db.league_races, async () => {
    const local = await db.league_races.get(id);
    // A change made while the server was answering is newer than the answer.
    const isChanged =
      local?.synced !== before?.synced ||
      local?.started_at !== before?.started_at;
    if (error || isChanged) return shownStart(local);
    if (!data) {
      await db.league_races.delete(id);
      return null;
    }
    await db.league_races.put({ ...data, id, synced: 1, pendingDelete: 0 });
    return data.started_at;
  });
}

/** Starts a heat's clock. Saved on the phone first, then sent (ADR 0011). */
export async function startLeagueRace(
  leagueId: number,
  runHeat: number,
  startedAt: string,
  deviceId: string,
): Promise<void> {
  const id = toId(leagueId, runHeat);
  await db.transaction("rw", db.league_races, async () => {
    const existing = await db.league_races.get(id);
    await db.league_races.put({
      id,
      league_id: leagueId,
      run_heat: runHeat,
      started_at: startedAt,
      device_id: deviceId,
      synced: 0,
      pendingDelete: 0,
      deleteFirst: existing && mustDelete(existing) ? 1 : 0,
    });
  });
  void syncPendingLeagueRaces();
}

/**
 * Resets a heat's start (the Timekeeper pressed Start heat by accident). The row is
 * marked rather than removed, so the Reset survives a reload and the sync
 * sweep retries it until the server has it. Recorded time_capture rows for
 * the heat are untouched: the Timer screen refuses a Reset while there are any.
 */
export async function clearLeagueRaceStart(
  leagueId: number,
  runHeat: number,
): Promise<void> {
  const id = toId(leagueId, runHeat);
  await db.transaction("rw", db.league_races, async () => {
    const existing = await db.league_races.get(id);
    await db.league_races.put({
      id,
      league_id: leagueId,
      run_heat: runHeat,
      started_at: existing?.started_at ?? null,
      device_id: existing?.device_id ?? null,
      synced: 0,
      pendingDelete: 1,
      deleteFirst: 0,
    });
  });
  void syncPendingLeagueRaces();
}

/** The start to show for a stored row, or null when the heat hasn't started. */
function shownStart(row: StoredLeagueRace | undefined): string | null {
  return row && row.pendingDelete === 0 ? row.started_at : null;
}

/** Whether a Reset of this heat still has to reach the server. */
function mustDelete(row: StoredLeagueRace): boolean {
  return row.pendingDelete === 1 || row.deleteFirst === 1;
}

/**
 * Stores that `sent` has reached the server, and returns true. If the
 * Timekeeper reset or started the heat while it was being sent, it does
 * nothing and returns false: the row now holds a change that still has to go.
 */
async function markSent(
  sent: StoredLeagueRace,
  store: () => PromiseLike<unknown>,
): Promise<boolean> {
  return db.transaction("rw", db.league_races, async () => {
    const current = await db.league_races.get(sent.id);
    if (
      current?.started_at !== sent.started_at ||
      current.pendingDelete !== sent.pendingDelete ||
      mustDelete(current) !== mustDelete(sent)
    ) {
      return false;
    }
    await store();
    return true;
  });
}

type SupabaseClient = ReturnType<typeof createClient>;

/** Returns whether the server took the Reset. */
async function sendReset(
  supabase: SupabaseClient,
  row: StoredLeagueRace,
): Promise<boolean> {
  // A reset that syncs after the heat closed must not delete the close with
  // it (ADR 0001). It counts as sent all the same: a closed heat's clock
  // stays as it was.
  const { error } = await supabase
    .from("league_race")
    .delete()
    .eq("league_id", row.league_id)
    .eq("run_heat", row.run_heat)
    .is("closed_at", null);
  return !error;
}

/**
 * Returns whether the server took the start, or already had one. A heat that
 * was Closed without a start takes none until it is reopened, so the start
 * stays unsent until then.
 */
async function sendStart(
  supabase: SupabaseClient,
  row: StoredLeagueRace,
): Promise<boolean> {
  const { league_id, run_heat, started_at, device_id } = row;
  const { error } = await supabase
    .from("league_race")
    .upsert(
      { league_id, run_heat, started_at, device_id },
      { onConflict: "league_id,run_heat", ignoreDuplicates: true },
    );
  if (error) return false;
  // Closing a heat that was never started creates its row with no start, and
  // the upsert above leaves an existing row alone — so fill in a start the
  // row doesn't have yet. First start still wins.
  const { error: fillError } = await supabase
    .from("league_race")
    .update({ started_at, device_id })
    .eq("league_id", league_id)
    .eq("run_heat", run_heat)
    .is("started_at", null);
  if (fillError) return false;
  // While the heat is Closed, that update changes nothing and gives no error.
  const { data, error: readError } = await supabase
    .from("league_race")
    .select("started_at")
    .eq("league_id", league_id)
    .eq("run_heat", run_heat)
    .maybeSingle();
  // No row means another phone has reset the heat since: this start was taken.
  return !readError && data?.started_at !== null;
}

let syncing = false;

/**
 * Sends each heat's unsent Reset and then its unsent start, so the server
 * ends up with what the Timekeeper did last on this phone. Each step is
 * stored once the server has it, and safe to repeat after a dropped
 * connection. Safe to call repeatedly/concurrently — re-entrant calls are
 * no-ops while a sync is already in flight.
 */
export async function syncPendingLeagueRaces(): Promise<void> {
  if (syncing) return;
  syncing = true;
  try {
    const pending = await db.league_races.where("synced").equals(0).toArray();
    if (pending.length === 0) return;

    const supabase = createClient();
    for (const row of pending) {
      const { id } = row;
      if (row.pendingDelete === 1) {
        if (await sendReset(supabase, row)) {
          await markSent(row, () => db.league_races.delete(id));
        }
        continue;
      }

      let start = row;
      if (row.deleteFirst === 1) {
        if (!(await sendReset(supabase, row))) continue;
        const stored = await markSent(row, () =>
          db.league_races.update(id, { deleteFirst: 0 }),
        );
        if (!stored) continue;
        start = { ...row, deleteFirst: 0 };
      }
      if (await sendStart(supabase, start)) {
        await markSent(start, () => db.league_races.update(id, { synced: 1 }));
      }
    }
  } finally {
    syncing = false;
  }
}

let sweepStarted = false;

/**
 * Starts the background sync sweep: on an interval, and on reconnect/tab
 * foreground, so a heat start made offline reaches other phones as soon as
 * connectivity returns. Idempotent — safe to call on every mount.
 */
export function startLeagueRaceSyncSweep(): () => void {
  void syncPendingLeagueRaces();
  if (sweepStarted) return () => {};
  sweepStarted = true;

  const interval = setInterval(() => void syncPendingLeagueRaces(), 5000);
  const onOnline = () => void syncPendingLeagueRaces();
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      void syncPendingLeagueRaces();
    }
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
