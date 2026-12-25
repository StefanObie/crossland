import type { Table } from "dexie";

import type { CaptureScreen } from "@/lib/capture/operator-note";
import { getDeviceId } from "@/lib/offline/device-id";
import { newId } from "@/lib/offline/ids";
import { pushRows } from "@/lib/offline/push-rows";
import { oneAtATime, type Sender } from "@/lib/offline/sender";
import type { SendState } from "@/lib/offline/unsent-count";
import type { Database } from "@/lib/supabase/database.types";

// author_id is left out: the database always sets it from the session.
export type OperatorNote = Omit<
  Database["public"]["Tables"]["operator_note"]["Row"],
  "author_id"
>;

/** A note as the phone stores it. */
export interface StoredNote extends SendState {
  id: string;
  note: OperatorNote;
}

/**
 * Adds notes on the server, leaving alone those it already has: a note is
 * never edited.
 */
export type AddNotes = (
  notes: OperatorNote[],
) => PromiseLike<{ error: { code: string } | null }>;

/** The phone's Operator notes. They are only ever added. */
export function createOperatorNotes(
  table: Table<StoredNote, string>,
  send: AddNotes,
  sender: Sender,
) {
  const sendUnsent = oneAtATime(async () => {
    const unsent = await table.where("sent").equals(0).toArray();
    if (unsent.length === 0) return;
    const arrived = await pushRows(
      unsent.map((stored) => stored.note),
      send,
    );
    await table.bulkUpdate(
      [...arrived].map((id) => ({ key: id, changes: { sent: 1 } })),
    );
  });

  return {
    sendUnsent,

    /** Stores a note on the phone, and then sends it (ADR 0011). */
    async add({
      leagueId,
      runHeat,
      screen,
      anchor,
      body,
    }: {
      leagueId: number;
      runHeat: number;
      screen: CaptureScreen;
      anchor: number;
      body: string;
    }): Promise<void> {
      const note: OperatorNote = {
        id: newId(),
        league_id: leagueId,
        run_heat: runHeat,
        screen,
        anchor,
        body,
        device_id: getDeviceId(),
        created_at: new Date().toISOString(),
      };
      await table.put({
        id: note.id,
        sent: 0,
        waitingSince: Date.now(),
        note,
      });
      sender.sendNow();
    },
  };
}
