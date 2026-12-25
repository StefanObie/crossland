/**
 * Stand-ins for the tests of the offline module: a phone's storage, and a
 * server that can be slow or fail. Each test file calls `setUpFakePhone`.
 */

import Dexie from "dexie";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, expect, vi } from "vitest";

import type { PositionCapture, TimeCapture } from "./race-captures";
import { createOfflineStore, type OfflineStore, type Server } from "./store";

export const RACE = { leagueId: 1, runHeat: 3 };

export type AnyCapture = TimeCapture | PositionCapture;

/** Stops the screens a test opened, so none keeps sending in the next test. */
let openScreens: { close: () => void }[] = [];

export function setUpFakePhone() {
  // Dexie only watches a store for changes when it finds storage of its own,
  // even though each phone here brings another.
  Dexie.dependencies.indexedDB = new IDBFactory();

  beforeEach(() => {
    // Not the timers that the phone's storage needs.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("localStorage", { getItem: () => "test-phone" });
  });

  afterEach(() => {
    for (const screen of openScreens) screen.close();
    openScreens = [];
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
}

/** An empty phone. Making a store for it again is what a reload does. */
export function newPhone() {
  return { indexedDB: new IDBFactory(), IDBKeyRange };
}

export type Phone = ReturnType<typeof newPhone>;

type Operation =
  | "times"
  | "positions"
  | "notes"
  | "readHeat"
  | "seesLeague"
  | "resetHeat"
  | "insertHeat"
  | "fillHeatStart";

type ServerOperation = Operation | "any";

export interface ServerHeat {
  started_at: string | null;
  device_id: string | null;
  closed_at: string | null;
}

export type Note = Parameters<Server["addNotes"]>[0][number];

/**
 * Stands in for the database, as Supabase answers it: a refused write is an
 * error, except that a refused Reset deletes nothing and says nothing.
 */
export function fakeServer({
  times: timeRows = [],
  positions: positionRows = [],
}: { times?: TimeCapture[]; positions?: PositionCapture[] } = {}) {
  const times = new Map(timeRows.map((row) => [row.id, row]));
  const positions = new Map(positionRows.map((row) => [row.id, row]));
  const notes = new Map<string, Note>();
  const heats = new Map<string, ServerHeat>();
  const held = new Map<ServerOperation, Promise<void>>();
  let busy = 0;

  /** `empty` is what comes with the error when there is no answer. */
  async function answer<Empty extends object, Answer>(
    operation: Operation,
    empty: Empty,
    apply: () => Answer,
  ) {
    busy += 1;
    server.calls.push(operation);
    await (held.get(operation) ?? held.get("any"));
    await settle();
    busy -= 1;
    const noAnswer = { ...empty, error: { code: "" } };
    if (server.offline) return noAnswer;
    const result = apply();
    return server.loseReplies ? noAnswer : result;
  }

  function upsert<Row extends AnyCapture>(
    operation: "times" | "positions",
    table: Map<string, Row>,
  ) {
    return (
      sent: Row[],
      { ignoreDuplicates }: { ignoreDuplicates: boolean },
    ) => {
      server.requests.push(sent.map(timeOf));
      return answer(operation, {}, () => {
        const { refuse } = server;
        if (refuse && sent.some((row) => timeOf(row) === refuse.time)) {
          return { error: { code: refuse.code } };
        }
        for (const row of sent) {
          if (ignoreDuplicates && table.has(row.id)) continue;
          table.set(row.id, { ...row });
        }
        return { error: null };
      });
    };
  }

  const key = (race: { league_id: number; run_heat: number }) =>
    `${race.league_id}:${race.run_heat}`;

  const api: Server = {
    sendTimes: upsert("times", times),
    sendPositions: upsert("positions", positions),
    addNotes: (sent) =>
      answer("notes", {}, () => {
        for (const note of sent) {
          if (!notes.has(note.id)) notes.set(note.id, { ...note });
        }
        return { error: null };
      }),
    readHeat: (race) =>
      answer("readHeat", { data: null }, () => {
        const heat = server.outsider ? undefined : heats.get(key(race));
        return { data: heat ? { ...heat } : null, error: null };
      }),
    resetHeat: (race) =>
      answer("resetHeat", { deleted: false }, () => {
        const heat = heats.get(key(race));
        const deletes =
          heat !== undefined &&
          heat.closed_at === null &&
          !server.forbidReset &&
          !server.outsider;
        if (deletes) heats.delete(key(race));
        return { deleted: deletes, error: null };
      }),
    seesLeague: () =>
      answer("seesLeague", { data: false }, () => ({
        data: !server.outsider,
        error: null,
      })),
    insertHeat: (row) =>
      answer("insertHeat", {}, () => {
        if (server.outsider) return { error: { code: "42501" } };
        if (!heats.has(key(row))) {
          const { started_at, device_id } = row;
          heats.set(key(row), { started_at, device_id, closed_at: null });
        }
        return { error: null };
      }),
    fillHeatStart: (row) =>
      answer("fillHeatStart", {}, () => {
        const heat = heats.get(key(row));
        if (heat && heat.closed_at === null && heat.started_at === null) {
          heat.started_at = row.started_at;
          heat.device_id = row.device_id;
        }
        return { error: null };
      }),
  };

  const server = {
    ...api,
    offline: false,
    /** Takes the rows, but the phone gets no answer. */
    loseReplies: false,
    refuse: null as { time: string; code: string } | null,
    /** As for a Member who may not reset a heat. */
    forbidReset: false,
    /** As for someone who isn't on the League team, who sees no heats. */
    outsider: false,
    /** The times in each request that sends Captures. */
    requests: [] as string[][],
    /** Every request, by what it asked for. */
    calls: [] as Operation[],
    times: () => [...times.values()],
    positions: () => [...positions.values()],
    notes: () => [...notes.values()],
    shown: () => shownTimes([...times.values()]),
    heat: (race = RACE) =>
      heats.get(`${race.leagueId}:${race.runHeat}`) ?? null,
    setHeat(heat: Partial<ServerHeat>, race = RACE) {
      heats.set(`${race.leagueId}:${race.runHeat}`, {
        started_at: null,
        device_id: null,
        closed_at: null,
        ...heat,
      });
    },
    isIdle: () => busy === 0,
    /** Holds back requests until the returned function is called. */
    hold(operation: ServerOperation = "any") {
      let letThrough = () => {};
      held.set(
        operation,
        new Promise<void>((resolve) => (letThrough = resolve)),
      );
      return () => {
        held.delete(operation);
        letThrough();
      };
    },
  };
  return server;
}

export type FakeServer = ReturnType<typeof fakeServer>;

export function storeOn(phone: Phone, server: FakeServer): OfflineStore {
  return createOfflineStore(server, phone);
}

/** A Capture screen's times or positions as they are while the Race loads. */
export function openCaptures<Row extends AnyCapture, Values>(
  captureStore: {
    open: (
      race: typeof RACE,
      serverCaptures: Row[],
      onChange: (state: { captures: Row[]; next: number }) => void,
    ) => {
      record: (values: Values) => Promise<void>;
      void: (id: string, reason: string) => Promise<void>;
      replace: (id: string, reason: string, values: Values) => Promise<boolean>;
      close: () => void;
    };
  },
  serverCaptures: Row[],
  race = RACE,
) {
  let state: { captures: Row[]; next: number } | null = null;
  const opened = captureStore.open(
    race,
    serverCaptures.filter(
      (c) => c.league_id === race.leagueId && c.run_heat === race.runHeat,
    ),
    (next) => (state = next),
  );
  const captures = () => state?.captures ?? [];
  const screen = {
    race: opened,
    isLoaded: () => state !== null,
    captures,
    next: () => state?.next,
    shown: () => shownTimes(captures()),
    id: (time: string) =>
      captures().find((c) => timeOf(c) === time)?.id ?? "no such time",
    close: opened.close,
  };
  openScreens.push(screen);
  return screen;
}

export async function loaded<Screen extends { isLoaded: () => boolean }>(
  screen: Screen,
): Promise<Screen> {
  await vi.waitFor(() => expect(screen.isLoaded()).toBe(true));
  return screen;
}

export function openTimes(
  store: OfflineStore,
  server: FakeServer,
  race = RACE,
) {
  return loaded(openCaptures(store.times, server.times(), race));
}

export function openPositions(
  store: OfflineStore,
  server: FakeServer,
  race = RACE,
) {
  return loaded(openCaptures(store.positions, server.positions(), race));
}

/** The start of a heat on a Timer screen, with the page's copy of the heat. */
export function openHeatStart(
  store: OfflineStore,
  pageHeat: ServerHeat | null,
  race = RACE,
) {
  let state: { startedAt: string | null } | null = null;
  const opened = store.heatStarts.open(
    race,
    pageHeat,
    (startedAt) => (state = { startedAt }),
  );
  const screen = {
    start: opened.start,
    reset: opened.reset,
    isLoaded: () => state !== null,
    startedAt: () => state?.startedAt,
    close: opened.close,
  };
  openScreens.push(screen);
  return screen;
}

/** The count of what hasn't been sent, as a Capture screen shows it. */
export function watchUnsent(store: OfflineStore) {
  const shown: number[] = [];
  const close = store.watchUnsent((count) => shown.push(count));
  openScreens.push({ close });
  return { shown: () => shown.at(-1) ?? 0, everShown: () => shown, close };
}

export function press(
  screen: { race: { record: (values: TimeValues) => Promise<void> } },
  elapsed_time: string,
) {
  return screen.race.record({ elapsed_time, is_placeholder: false });
}

type TimeValues = Pick<TimeCapture, "elapsed_time" | "is_placeholder">;

export function settle() {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

/** Waits until the phone has stopped sending, until something new happens. */
export async function nothingUnderWay(server: FakeServer) {
  let before = -1;
  while (before !== server.calls.length || !server.isIdle()) {
    before = server.calls.length;
    for (let i = 0; i < 5; i++) await settle();
  }
}

/** Lets the 5 seconds pass after which the phone tries again. */
export async function nextTry(server: FakeServer) {
  await nothingUnderWay(server);
  vi.advanceTimersToNextTimer();
  await nothingUnderWay(server);
}

export function timeOf(row: AnyCapture): string {
  return "elapsed_time" in row ? row.elapsed_time : "no time";
}

/** Like "#2 01:00.00 operator undo", in the order of the times. */
export function shownTimes(rows: AnyCapture[]): string[] {
  return rows
    .map((row) => {
      const number = "seq" in row ? row.seq : row.position;
      return { time: timeOf(row), text: label(number, timeOf(row), row) };
    })
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((row) => row.text);
}

export function label(number: number, what: string, row: AnyCapture): string {
  return `#${number} ${what}${row.voided ? ` ${row.void_reason}` : ""}`;
}
