/**
 * Everything the phone keeps and sends from the Capture screens: times,
 * positions, heat starts and Operator notes. It is on the phone before anything
 * is sent (ADR 0011), and while any Capture screen is open, all of it is sent,
 * whatever its heat. A screen never deals with sending: it can only show how
 * much still waits.
 */

import Dexie, { type DexieOptions, type Table } from "dexie";

import {
  createHeatStarts,
  type HeatServer,
  type StoredStart,
} from "@/lib/offline/heat-starts";
import {
  createOperatorNotes,
  type AddNotes,
  type StoredNote,
} from "@/lib/offline/operator-notes";
import {
  createRaceCaptures,
  POSITIONS,
  TIMES,
  type PositionCapture,
  type SendCaptures,
  type StoredCapture,
  type TimeCapture,
} from "@/lib/offline/race-captures";
import { createSender } from "@/lib/offline/sender";
import { createUnsentCount } from "@/lib/offline/unsent-count";

/** What the phone asks of the server. */
export interface Server extends HeatServer {
  sendTimes: SendCaptures<TimeCapture>;
  sendPositions: SendCaptures<PositionCapture>;
  addNotes: AddNotes;
}

/** `storage` is for tests, which have no browser. */
export function createOfflineStore(
  server: Server,
  storage?: Pick<DexieOptions, "indexedDB" | "IDBKeyRange">,
) {
  const db = new Dexie("crossland-offline", storage) as Dexie & {
    times: Table<StoredCapture<TimeCapture>, string>;
    positions: Table<StoredCapture<PositionCapture>, string>;
    notes: Table<StoredNote, string>;
    starts: Table<StoredStart, string>;
  };
  db.version(1).stores({
    times: "id, race, sent",
    positions: "id, race, sent",
    notes: "id, sent",
    starts: "race, sent",
  });

  const sender = createSender(() => [
    times.sendUnsent,
    positions.sendUnsent,
    heatStarts.sendUnsent,
    notes.sendUnsent,
  ]);
  const times = createRaceCaptures(TIMES, db.times, server.sendTimes, sender);
  const positions = createRaceCaptures(
    POSITIONS,
    db.positions,
    server.sendPositions,
    sender,
  );
  const heatStarts = createHeatStarts(db.starts, server, sender);
  const notes = createOperatorNotes(db.notes, server.addNotes, sender);

  const watchUnsent = createUnsentCount([
    db.times,
    db.positions,
    db.starts,
    db.notes,
  ]);

  return { times, positions, heatStarts, notes, watchUnsent };
}

export type OfflineStore = ReturnType<typeof createOfflineStore>;
