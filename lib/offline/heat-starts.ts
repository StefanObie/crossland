import type { Table } from "dexie";

import { getDeviceId } from "@/lib/offline/device-id";
import { oneAtATime, type Sender } from "@/lib/offline/sender";
import { waitingSince, type SendState } from "@/lib/offline/unsent-count";
import type { Database } from "@/lib/supabase/database.types";

type LeagueRace = Database["public"]["Tables"]["league_race"]["Row"];

// Only the Timer screen's own columns. Whether the heat is Closed is on the
// same row, but only saving a Reconciliation and reopening write it — see
// heat-closed-store for how phones keep it.
type Start = Pick<LeagueRace, "started_at" | "device_id">;
type Heat = Pick<LeagueRace, "league_id" | "run_heat">;

const NOT_STARTED: Start = { started_at: null, device_id: null };

/**
 * A heat's start as the phone stores it: what the Timekeeper did last on this
 * phone, or else what the server last said. It's the clock that the heat's
 * times are measured against. It stays after a Reset.
 */
export interface StoredStart extends Heat, Start, SendState {
  race: string;
  /** A Reset still has to reach the server. */
  unsentReset: boolean;
  /**
   * `started_at` still has to reach the server. After a Reset that is unsent
   * too, the Reset goes first: a start never replaces one the server has.
   */
  unsentStart: boolean;
  /** 1 when neither is unsent. */
  sent: 0 | 1;
  /** Counts the changes made on this phone. */
  revision: number;
  /**
   * The starts this phone knows are gone. A page can be older than the phone,
   * and mustn't bring one of them back.
   */
  goneStarts: string[];
}

type Answer = PromiseLike<{ error: { code: string } | null }>;

/** What the phone asks of the server's heats. */
export interface HeatServer {
  readHeat: (heat: Heat) => PromiseLike<{
    data: (Start & Pick<LeagueRace, "closed_at">) | null;
    error: { code: string } | null;
  }>;
  /**
   * Whether this user is on the League team. Nobody else sees its heats, so
   * only then does a heat that isn't there mean there is none.
   */
  seesLeague: (heat: Heat) => PromiseLike<{
    data: boolean;
    error: { code: string } | null;
  }>;
  /**
   * Removes the heat unless it is Closed. `deleted` is false when there was
   * nothing it could remove.
   */
  resetHeat: (heat: Heat) => PromiseLike<{
    deleted: boolean;
    error: { code: string } | null;
  }>;
  /** Adds the heat with its start, leaving alone one that exists. */
  insertHeat: (heat: Heat & Start) => Answer;
  /** Gives a heat that isn't Closed a start, if it has none. */
  fillHeatStart: (heat: Heat & Start) => Answer;
}

/**
 * The phone's heat starts. The first start of a heat wins, a Reset removes it
 * while the heat isn't Closed, and neither changes a Closed heat.
 */
export function createHeatStarts(
  table: Table<StoredStart, string>,
  server: HeatServer,
  sender: Sender,
) {
  const db = table.db;

  /**
   * Returns what the server has after the Reset, or null when the Reset still
   * has to go. A Closed heat's clock stays as it was, so a Reset that arrives
   * after the close counts as sent.
   */
  async function sendReset(heat: Heat): Promise<Start | null> {
    // Read first: a start that arrives after this finds no heat to reset is
    // newer than the Reset, and is left alone.
    const { data: before, error: readError } = await server.readHeat(heat);
    if (readError) return null;
    if (!before) {
      const { data: onTeam, error } = await server.seesLeague(heat);
      return !error && onTeam ? NOT_STARTED : null;
    }
    const { deleted, error } = await server.resetHeat(heat);
    if (error) return null;
    if (deleted) return NOT_STARTED;
    // Nothing was deleted: the heat is Closed, or this Member may not reset
    // it. The database gives no error in either case.
    if (before.closed_at === null) return null;
    return { started_at: before.started_at, device_id: before.device_id };
  }

  /**
   * Returns what the server has after the start, or null when the start still
   * has to go. A heat that was Closed without a start takes none until it is
   * reopened.
   */
  async function sendStart(
    start: Heat & Start,
  ): Promise<Partial<Start> | null> {
    const { error } = await server.insertHeat(start);
    if (error) return null;
    // Closing a heat that was never started creates its row with no start,
    // which the insert leaves alone.
    const { error: fillError } = await server.fillHeatStart(start);
    if (fillError) return null;
    // While the heat is Closed, that fill changes nothing and gives no error.
    const { data, error: readError } = await server.readHeat(start);
    if (readError) return null;
    // No row means another phone has reset the heat since: this one was taken.
    if (!data) return {};
    if (data.started_at === null) return null;
    return { started_at: data.started_at, device_id: data.device_id };
  }

  /**
   * Stores how far a heat's sending got, and returns true. If the Timekeeper
   * reset or started the heat meanwhile, it does nothing and returns false:
   * the row now holds a change that still has to go.
   */
  async function storeProgress(start: StoredStart): Promise<boolean> {
    return db.transaction("rw", table, async () => {
      const current = await table.get(start.race);
      if (current?.revision !== start.revision) return false;
      await table.put({
        ...start,
        sent: start.unsentReset || start.unsentStart ? 0 : 1,
      });
      return true;
    });
  }

  /** Sends a heat's unsent Reset and then its unsent start. */
  async function sendHeat(stored: StoredStart): Promise<void> {
    let start = stored;
    if (start.unsentReset) {
      const onServer = await sendReset(heatOf(start));
      if (!onServer) return;
      const kept = start.unsentStart ? {} : onServer;
      start = { ...start, ...kept, unsentReset: false };
      if (!(await storeProgress(start))) return;
    }
    if (start.unsentStart) {
      const { started_at, device_id } = start;
      const onServer = await sendStart({
        ...heatOf(start),
        started_at,
        device_id,
      });
      // The server's start is the first one, which may be another phone's.
      if (onServer) {
        await storeProgress({ ...start, ...onServer, unsentStart: false });
      }
    }
  }

  const sendUnsent = oneAtATime(async () => {
    const unsent = await table.where("sent").equals(0).toArray();
    for (const start of unsent) await sendHeat(start);
  });

  /**
   * Stores the server's start as this phone's copy, unless the phone has a
   * change of its own that is newer. Without an answer the stored start stays.
   * Returns the start to show.
   */
  async function refresh(race: string, heat: Heat): Promise<string | null> {
    const before = await table.get(race);
    if (before?.sent === 0) return before.started_at;
    const { data, error } = await server.readHeat(heat);
    return db.transaction("rw", table, async () => {
      const local = await table.get(race);
      // A change made while the server was answering is newer than the answer.
      if (error || local?.revision !== before?.revision) {
        return local?.started_at ?? null;
      }
      if (!data && !local) return null;
      const { started_at, device_id } = data ?? NOT_STARTED;
      await table.put(storedCopy(race, heat, { started_at, device_id }, local));
      return started_at;
    });
  }

  /**
   * Opens a heat's start, with the page's copy of the heat. `onChange` gets
   * when the heat started, or null: first from the phone, without waiting for
   * the network, then from the server, and again after every start and Reset
   * made here. Until `close`, the phone keeps sending.
   */
  function open(
    { leagueId, runHeat }: { leagueId: number; runHeat: number },
    pageHeat: Start | null,
    onChange: (startedAt: string | null) => void,
  ) {
    const race = `${leagueId}:${runHeat}`;
    const heat = { league_id: leagueId, run_heat: runHeat };
    let closed = false;
    const show = (startedAt: string | null) => {
      if (!closed) onChange(startedAt);
    };

    async function load(): Promise<void> {
      const stored = await db.transaction("rw", table, async () => {
        const local = await table.get(race);
        if (!pageHeat || (local && !isNews(pageHeat, local))) return local;
        const { started_at, device_id } = pageHeat;
        const copy = storedCopy(race, heat, { started_at, device_id }, local);
        await table.put(copy);
        return copy;
      });
      show(stored?.started_at ?? null);

      // An unsent change may turn out to be the second start of this heat.
      if (stored?.sent === 0) await sendUnsent();
      if (closed) return;
      show(await refresh(race, heat));
    }

    /** Stores what the Timekeeper did on this phone, then sends it. */
    async function change(
      next: (
        local: StoredStart | undefined,
      ) => Start & Pick<StoredStart, "unsentReset" | "unsentStart">,
    ): Promise<void> {
      const stored = await db.transaction("rw", table, async () => {
        const local = await table.get(race);
        const changed = next(local);
        const start: StoredStart = {
          ...heat,
          ...changed,
          race,
          sent: 0,
          waitingSince: waitingSince(local),
          revision: (local?.revision ?? 0) + 1,
          goneStarts: goneStarts(local, changed.started_at),
        };
        await table.put(start);
        return start;
      });
      show(stored.started_at);
      sender.sendNow();
    }

    void load();
    const stopSending = sender.keepSending();

    return {
      start(startedAt: string): Promise<void> {
        const device_id = getDeviceId();
        return change((local) => ({
          started_at: startedAt,
          device_id,
          unsentReset: local?.unsentReset ?? false,
          unsentStart: true,
        }));
      },

      /** For a Start heat pressed by accident. */
      reset(): Promise<void> {
        return change(() => ({
          ...NOT_STARTED,
          unsentReset: true,
          unsentStart: false,
        }));
      },

      close(): void {
        closed = true;
        stopSending();
      },
    };
  }

  return { open, sendUnsent };
}

/** A start that this phone has nothing of its own to send for. */
function storedCopy(
  race: string,
  heat: Heat,
  start: Start,
  local: StoredStart | undefined,
): StoredStart {
  return {
    ...heat,
    ...start,
    race,
    unsentReset: false,
    unsentStart: false,
    sent: 1,
    revision: local?.revision ?? 0,
    goneStarts: goneStarts(local, start.started_at),
  };
}

/** The gone starts, once `startedAt` has taken the place of the stored one. */
function goneStarts(
  local: StoredStart | undefined,
  startedAt: string | null,
): string[] {
  const gone = local?.goneStarts ?? [];
  return local?.started_at && !startedAt ? [...gone, local.started_at] : gone;
}

/**
 * Whether the page knows of a start that the phone, which has none and nothing
 * to send, hasn't heard of.
 */
function isNews({ started_at }: Start, local: StoredStart): boolean {
  if (local.sent === 0 || local.started_at || !started_at) return false;
  // The phone and the server write the same instant differently.
  const time = Date.parse(started_at);
  return !local.goneStarts.some((gone) => Date.parse(gone) === time);
}

function heatOf({ league_id, run_heat }: Heat): Heat {
  return { league_id, run_heat };
}
