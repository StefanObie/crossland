import type { Table } from "dexie";

import { getDeviceId } from "@/lib/offline/device-id";
import { newId } from "@/lib/offline/ids";
import { pushRows } from "@/lib/offline/push-rows";
import { oneAtATime, type Sender } from "@/lib/offline/sender";
import { waitingSince, type SendState } from "@/lib/offline/unsent-count";
import type { Database } from "@/lib/supabase/database.types";

type Tables = Database["public"]["Tables"];

// author_id is left out: the database always sets it from the session.
export type TimeCapture = Omit<Tables["time_capture"]["Row"], "author_id">;

// The database also sets association_id and athlete_id, from the League and the
// Athlete number, so the phone never needs to know them.
export type PositionCapture = Omit<
  Tables["position_capture"]["Row"],
  "association_id" | "athlete_id" | "author_id"
>;

/** The columns that times and positions share. */
export type CaptureRow = Pick<
  TimeCapture & PositionCapture,
  "id" | "league_id" | "run_heat" | "device_id" | "voided" | "void_reason"
>;

/** What times and positions each do in their own way. */
interface CaptureKind<Row extends CaptureRow, Values> {
  numberOf: (capture: Row) => number;
  create: (
    shared: CaptureRow,
    number: number,
    madeAt: string,
    values: Values,
  ) => Row;
}

export const TIMES: CaptureKind<
  TimeCapture,
  Pick<TimeCapture, "elapsed_time" | "is_placeholder">
> = {
  numberOf: (capture) => capture.seq,
  create: (shared, seq, captured_at, values) => ({
    ...shared,
    seq,
    captured_at,
    ...values,
  }),
};

export const POSITIONS: CaptureKind<
  PositionCapture,
  Pick<PositionCapture, "athlete_no">
> = {
  numberOf: (capture) => capture.position,
  create: (shared, position, scanned_at, values) => ({
    ...shared,
    position,
    scanned_at,
    ...values,
  }),
};

/**
 * Upserts Captures on the server by their id. With `ignoreDuplicates`, one the
 * server already has stays as it is there.
 */
export type SendCaptures<Row> = (
  captures: Row[],
  options: { ignoreDuplicates: boolean },
) => PromiseLike<{ error: { code: string } | null }>;

/** A Race's Captures, voided ones included. */
export interface RaceCaptures<Row> {
  captures: Row[];
  /** The number the next Capture gets. */
  next: number;
}

/** A Capture as the phone stores it. */
export interface StoredCapture<Row> extends SendState {
  id: string;
  race: string;
  capture: Row;
}

/**
 * The phone's Captures of one kind. It numbers them, stores them, and sends
 * them until the server has them all. A Capture is on the phone before anything
 * is sent (ADR 0011), and never changes except by being voided (ADR 0006).
 */
export function createRaceCaptures<Row extends CaptureRow, Values>(
  kind: CaptureKind<Row, Values>,
  table: Table<StoredCapture<Row>, string>,
  send: SendCaptures<Row>,
  sender: Sender,
) {
  const db = table.db;

  /** Sends every Race's unsent Captures. */
  const sendUnsent = oneAtATime(async () => {
    const unsent = await table.where("sent").equals(0).toArray();
    const captures = unsent.map((stored) => stored.capture);
    await sendBatch(captures.filter((capture) => capture.voided));
    await sendBatch(captures.filter((capture) => !capture.voided));
  });

  /** `captures` are either all voided or all not. */
  async function sendBatch(captures: Row[]): Promise<void> {
    if (captures.length === 0) return;
    const { voided } = captures[0];
    // One that isn't voided may have arrived before without the phone hearing
    // so, and been voided on another phone since. That void has to stay.
    const arrived = await pushRows(captures, (batch) =>
      send(batch, { ignoreDuplicates: !voided }),
    );
    await db.transaction("rw", table, async () => {
      for (const id of arrived) {
        const stored = await table.get(id);
        // One voided while it was being sent still has its void to send.
        if (stored?.capture.voided !== voided) continue;
        await table.put({ ...stored, sent: 1 });
      }
    });
  }

  /**
   * Opens a Race with the server's copy of its Captures. `onChange` gets the
   * Race's Captures once they have loaded, and again after every change.
   * Until `close`, everything unsent on this phone is sent.
   */
  function open(
    { leagueId, runHeat }: { leagueId: number; runHeat: number },
    serverCaptures: Row[],
    onChange: (race: RaceCaptures<Row>) => void,
  ) {
    const raceKey = `${leagueId}:${runHeat}`;
    let closed = false;

    async function read(): Promise<RaceCaptures<Row>> {
      const stored = await table.where({ race: raceKey }).toArray();
      const captures = stored.map((s) => s.capture);
      const active = captures.filter((c) => !c.voided).map(kind.numberOf);
      return { captures, next: Math.max(0, ...active) + 1 };
    }

    function store(capture: Row, state: SendState) {
      return table.put({ id: capture.id, race: raceKey, capture, ...state });
    }

    function storeNew(capture: Row) {
      return store(capture, { sent: 0, waitingSince: Date.now() });
    }

    /**
     * Makes a change and shows it. The phone's storage does one transaction
     * after another, so each change sees the ones before it, and a press made
     * while the Race still loads is numbered after what loads.
     */
    async function change(work: () => Promise<void>): Promise<void> {
      const changed = await db.transaction("rw", table, async () => {
        await work();
        return read();
      });
      if (!closed) onChange(changed);
      sender.sendNow();
    }

    void change(async () => {
      for (const capture of serverCaptures) {
        // A void is never reversed, so the copy that has one is right.
        const local = await table.get(capture.id);
        if (!local || capture.voided) await store(capture, { sent: 1 });
      }
    });

    /** Called at the press, so waiting for the storage doesn't delay its time. */
    function newCapture(values: Values): (number: number) => Row {
      const madeAt = new Date().toISOString();
      const shared = {
        id: newId(),
        league_id: leagueId,
        run_heat: runHeat,
        device_id: getDeviceId(),
        voided: false,
        void_reason: null,
      };
      return (number) => kind.create(shared, number, madeAt, values);
    }

    /** Voids a Capture and returns it, or undefined if it already was. */
    async function voidStored(
      id: string,
      reason: string,
    ): Promise<Row | undefined> {
      const stored = await table.get(id);
      if (!stored || stored.capture.voided) return undefined;
      const capture = { ...stored.capture, voided: true, void_reason: reason };
      await table.put({
        ...stored,
        sent: 0,
        waitingSince: waitingSince(stored),
        capture,
      });
      return stored.capture;
    }

    const stopSending = sender.keepSending();

    return {
      /** Records a Capture with the next number. */
      async record(values: Values): Promise<void> {
        const create = newCapture(values);
        await change(async () => {
          await storeNew(create((await read()).next));
        });
      },

      /** Voids a Capture, which frees its number if it was the last. */
      async void(id: string, reason: string): Promise<void> {
        await change(async () => {
          await voidStored(id, reason);
        });
      },

      /**
       * Voids a Capture and records another with the same number. If it was
       * already voided, it does nothing and returns false.
       */
      async replace(
        id: string,
        reason: string,
        values: Values,
      ): Promise<boolean> {
        const create = newCapture(values);
        let replaced = false;
        await change(async () => {
          const old = await voidStored(id, reason);
          if (!old) return;
          await storeNew(create(kind.numberOf(old)));
          replaced = true;
        });
        return replaced;
      },

      close(): void {
        closed = true;
        stopSending();
      },
    };
  }

  return { open, sendUnsent };
}

export type CaptureStore<Row extends CaptureRow, Values> = ReturnType<
  typeof createRaceCaptures<Row, Values>
>;
