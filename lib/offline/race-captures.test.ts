import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createCaptureStore,
  POSITIONS,
  TIMES,
  type PositionCapture,
  type SendCaptures,
  type TimeCapture,
} from "./race-captures";

const RACE = { leagueId: 1, runHeat: 3 };

/** Stops the screens a test opened, so none keeps sending in the next test. */
let openScreens: { close: () => void }[] = [];

beforeEach(() => {
  // Only the timer that sends again: the phone's storage needs the others.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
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

describe("numbering", () => {
  it("numbers two presses in the same instant #1 and #2, in order", async () => {
    const screen = await openTimer(newPhone(), fakeServer());

    await Promise.all([press(screen, "01:00.00"), press(screen, "01:00.01")]);

    expect(screen.shown()).toEqual(["#1 01:00.00", "#2 01:00.01"]);
  });

  it("numbers a press made before the Race has loaded after the server's", async () => {
    const server = fakeServer([time({ id: "a", seq: 1 })]);
    const screen = openWithoutWaiting(newPhone(), server);

    await press(screen, "02:00.00");

    expect(screen.shown()).toEqual(["#1 01:00.00", "#2 02:00.00"]);
  });

  it("frees the number of an undone Capture for the next one", async () => {
    const screen = await openTimer(newPhone(), fakeServer());
    await press(screen, "01:00.00");
    await press(screen, "02:00.00");

    await screen.race.void(screen.id("02:00.00"), "operator undo");
    expect(screen.next()).toBe(2);
    await press(screen, "03:00.00");

    expect(screen.shown()).toEqual([
      "#1 01:00.00",
      "#2 02:00.00 operator undo",
      "#2 03:00.00",
    ]);
  });

  it("numbers each Race by itself", async () => {
    const phone = newPhone();
    const server = fakeServer();
    const store = timerStore(phone, server);
    const first = await open(store, server, { leagueId: 1, runHeat: 1 });
    const second = await open(store, server, { leagueId: 1, runHeat: 2 });

    await press(first, "01:00.00");
    await press(second, "02:00.00");

    expect(first.shown()).toEqual(["#1 01:00.00"]);
    expect(second.shown()).toEqual(["#1 02:00.00"]);
  });
});

describe("replacing a Position capture", () => {
  it("voids the Skip and records the athlete at its position", async () => {
    const server = fakeServer<PositionCapture>();
    const screen = await openPosition(newPhone(), server);
    await screen.race.record({ athlete_no: null });
    await screen.race.record({ athlete_no: 90022 });

    await screen.race.replace(screen.captures()[0].id, "filled", {
      athlete_no: 90021,
    });

    const expected = ["#1 skip filled", "#1 90021", "#2 90022"];
    expect(positions(screen.captures())).toEqual(expected);
    await vi.waitFor(() =>
      expect(positions(server.captures())).toEqual(expected),
    );
  });

  it("does nothing the second time, and says so", async () => {
    const screen = await openPosition(
      newPhone(),
      fakeServer<PositionCapture>(),
    );
    await screen.race.record({ athlete_no: null });
    const { id } = screen.captures()[0];

    const replaced = await Promise.all([
      screen.race.replace(id, "filled", { athlete_no: 90021 }),
      screen.race.replace(id, "filled", { athlete_no: 90021 }),
    ]);

    expect(replaced).toEqual([true, false]);
    expect(positions(screen.captures())).toEqual([
      "#1 skip filled",
      "#1 90021",
    ]);
  });
});

describe("a phone and a server that differ", () => {
  it("shows a Capture voided on another phone as voided after a reload", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openTimer(phone, server);
    await press(screen, "01:00.00");
    await vi.waitFor(() => expect(server.shown()).toEqual(["#1 01:00.00"]));

    const other = await openTimer(newPhone(), server);
    await other.race.void(other.id("01:00.00"), "operator undo");
    await vi.waitFor(() =>
      expect(server.shown()).toEqual(["#1 01:00.00 operator undo"]),
    );

    const reloaded = await reload(screen, phone, server);
    expect(reloaded.shown()).toEqual(["#1 01:00.00 operator undo"]);
    expect(reloaded.next()).toBe(1);
  });

  it("keeps an Undo that the server hasn't had yet", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openTimer(phone, server);
    await press(screen, "01:00.00");
    await vi.waitFor(() => expect(server.shown()).toEqual(["#1 01:00.00"]));

    server.offline = true;
    await screen.race.void(screen.id("01:00.00"), "operator undo");

    const reloaded = await reload(screen, phone, server);
    expect(reloaded.shown()).toEqual(["#1 01:00.00 operator undo"]);
  });

  it("doesn't bring a voided Capture back by sending it again", async () => {
    const server = fakeServer();
    const screen = await openTimer(newPhone(), server);
    // It arrives, but the phone never hears so and keeps it as unsent.
    server.loseReplies = true;
    await press(screen, "01:00.00");
    await vi.waitFor(() => expect(server.shown()).toEqual(["#1 01:00.00"]));

    const other = await openTimer(newPhone(), server);
    server.loseReplies = false;
    await other.race.void(other.id("01:00.00"), "operator undo");
    await vi.waitFor(() =>
      expect(server.shown()).toEqual(["#1 01:00.00 operator undo"]),
    );

    const before = server.requests.length;
    vi.advanceTimersToNextTimer();
    await vi.waitFor(() =>
      expect(server.requests.length).toBeGreaterThan(before),
    );
    expect(server.shown()).toEqual(["#1 01:00.00 operator undo"]);
  });
});

describe("sending", () => {
  it("sends what the signal held back in one batch, once it returns", async () => {
    const server = fakeServer();
    const screen = await openTimer(newPhone(), server);
    server.offline = true;
    await press(screen, "01:00.00");
    await press(screen, "02:00.00");
    expect(server.shown()).toEqual([]);

    await nothingUnderWay(server);
    server.offline = false;
    server.requests = [];
    window.dispatchEvent(new Event("online"));

    await vi.waitFor(() =>
      expect(server.shown()).toEqual(["#1 01:00.00", "#2 02:00.00"]),
    );
    expect(server.requests).toEqual([["01:00.00", "02:00.00"]]);
  });

  it("doesn't send one at a time while there is no signal", async () => {
    const server = fakeServer();
    server.offline = true;
    const phone = newPhone();
    const screen = await openTimer(phone, server);
    await press(screen, "01:00.00");
    await press(screen, "02:00.00");
    await nothingUnderWay(server);
    server.requests = [];

    await reload(screen, phone, server);

    await nothingUnderWay(server);
    expect(server.requests).toEqual([["01:00.00", "02:00.00"]]);
  });

  it("sends a Capture and an Undo after a reload, when they hadn't been sent", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openTimer(phone, server);
    await press(screen, "01:00.00");
    await vi.waitFor(() => expect(server.shown()).toEqual(["#1 01:00.00"]));
    server.offline = true;
    await screen.race.void(screen.id("01:00.00"), "operator undo");
    await press(screen, "02:00.00");

    const reloaded = await reload(screen, phone, server);
    const expected = ["#1 01:00.00 operator undo", "#1 02:00.00"];
    expect(reloaded.shown()).toEqual(expected);
    expect(server.shown()).toEqual(["#1 01:00.00"]);

    server.offline = false;
    vi.advanceTimersToNextTimer();
    await vi.waitFor(() => expect(server.shown()).toEqual(expected));
  });

  it("sends another Race's Captures too, from whichever Race is open", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openTimer(phone, server);
    server.offline = true;
    await press(screen, "01:00.00");
    screen.close();

    server.offline = false;
    await open(timerStore(phone, server), server, { leagueId: 1, runHeat: 4 });

    await vi.waitFor(() => expect(server.shown()).toEqual(["#1 01:00.00"]));
  });

  it("sends a Capture and an Undo made while an earlier Capture is being sent", async () => {
    const server = fakeServer();
    const screen = await openTimer(newPhone(), server);
    const letThrough = server.hold();
    await press(screen, "01:00.00");
    await vi.waitFor(() => expect(server.isIdle()).toBe(false));

    await screen.race.void(screen.id("01:00.00"), "operator undo");
    await press(screen, "02:00.00");
    expect(server.shown()).toEqual([]);
    letThrough();

    await vi.waitFor(() =>
      expect(server.shown()).toEqual([
        "#1 01:00.00 operator undo",
        "#1 02:00.00",
      ]),
    );
  });

  // Postgres's codes for a row that RLS refuses, and for one that names an
  // athlete who is no longer there.
  it.each(["42501", "23503"])(
    "delivers the others when the server refuses one with %s",
    async (code) => {
      const server = fakeServer();
      const screen = await openTimer(newPhone(), server);
      server.offline = true;
      await press(screen, "01:00.00");
      await press(screen, "02:00.00");
      await press(screen, "03:00.00");
      await nothingUnderWay(server);

      server.refuse = { time: "02:00.00", code };
      server.offline = false;
      vi.advanceTimersToNextTimer();

      await vi.waitFor(() =>
        expect(server.shown()).toEqual(["#1 01:00.00", "#3 03:00.00"]),
      );
      // The phone still has it, and tries it again.
      expect(screen.shown()).toHaveLength(3);
      server.refuse = null;
      await nothingUnderWay(server);
      vi.advanceTimersToNextTimer();
      await vi.waitFor(() => expect(server.shown()).toHaveLength(3));
    },
  );

  it("stops when the last screen closes", async () => {
    const server = fakeServer();
    const screen = await openTimer(newPhone(), server);
    server.offline = true;
    await press(screen, "01:00.00");
    await nothingUnderWay(server);

    screen.close();

    expect(vi.getTimerCount()).toBe(0);
  });
});

type AnyCapture = TimeCapture | PositionCapture;

/** An empty phone. Opening it again is what a reload does. */
function newPhone() {
  return { indexedDB: new IDBFactory(), IDBKeyRange };
}

type Phone = ReturnType<typeof newPhone>;

interface FakeServer<Row> {
  offline: boolean;
  /** Takes the rows, but the phone gets no answer. */
  loseReplies: boolean;
  refuse: { time: string; code: string } | null;
  /** The times in each request. */
  requests: string[][];
  captures: () => Row[];
  shown: () => string[];
  isIdle: () => boolean;
  /** Holds back every request until the returned function is called. */
  hold: () => () => void;
  send: SendCaptures<Row>;
}

/** Stands in for a capture table, with Supabase's upsert. */
function fakeServer<Row extends AnyCapture = TimeCapture>(
  rows: Row[] = [],
): FakeServer<Row> {
  const table = new Map(rows.map((row) => [row.id, row]));
  let busy = 0;
  let released = Promise.resolve();
  const server: FakeServer<Row> = {
    offline: false,
    loseReplies: false,
    refuse: null,
    requests: [],
    captures: () => [...table.values()],
    shown: () => times([...table.values()]),
    isIdle: () => busy === 0,
    hold() {
      let letThrough = () => {};
      released = new Promise((resolve) => (letThrough = resolve));
      return letThrough;
    },
    send: async (sent, { ignoreDuplicates }) => {
      busy += 1;
      server.requests.push(sent.map(timeOf));
      await released;
      await settle();
      busy -= 1;
      if (server.offline) return { error: { code: "" } };
      const { refuse } = server;
      if (refuse && sent.some((row) => timeOf(row) === refuse.time)) {
        return { error: { code: refuse.code } };
      }
      for (const row of sent) {
        if (ignoreDuplicates && table.has(row.id)) continue;
        table.set(row.id, { ...row });
      }
      return { error: server.loseReplies ? { code: "" } : null };
    },
  };
  return server;
}

function timerStore(phone: Phone, server: FakeServer<TimeCapture>) {
  return createCaptureStore(TIMES, server.send, phone);
}

/** A screen as it is while the Race loads. */
function openStore<Row extends AnyCapture, Values>(
  store: ReturnType<typeof createCaptureStore<Row, Values>>,
  server: FakeServer<Row>,
  race = RACE,
) {
  let state: { captures: Row[]; next: number } | null = null;
  const opened = store.open(
    race,
    server
      .captures()
      .filter(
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
    shown: () => times(captures()),
    id: (time: string) =>
      captures().find((c) => timeOf(c) === time)?.id ?? "no such time",
    close: opened.close,
  };
  openScreens.push(screen);
  return screen;
}

async function open<Row extends AnyCapture, Values>(
  ...args: Parameters<typeof openStore<Row, Values>>
) {
  const screen = openStore(...args);
  await vi.waitFor(() => expect(screen.isLoaded()).toBe(true));
  return screen;
}

function openWithoutWaiting(phone: Phone, server: FakeServer<TimeCapture>) {
  return openStore(timerStore(phone, server), server);
}

function openTimer(phone: Phone, server: FakeServer<TimeCapture>) {
  return open(timerStore(phone, server), server);
}

function openPosition(phone: Phone, server: FakeServer<PositionCapture>) {
  return open(createCaptureStore(POSITIONS, server.send, phone), server);
}

function reload(
  screen: { close: () => void },
  phone: Phone,
  server: FakeServer<TimeCapture>,
) {
  screen.close();
  return openTimer(phone, server);
}

function press(
  screen: ReturnType<typeof openWithoutWaiting>,
  elapsed_time: string,
) {
  return screen.race.record({ elapsed_time, is_placeholder: false });
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

/** Waits until the phone has stopped sending, until something new happens. */
async function nothingUnderWay(server: FakeServer<TimeCapture>) {
  let before = -1;
  while (before !== server.requests.length || !server.isIdle()) {
    before = server.requests.length;
    for (let i = 0; i < 5; i++) await settle();
  }
}

function time(fields: Partial<TimeCapture>): TimeCapture {
  return {
    id: "a",
    league_id: RACE.leagueId,
    run_heat: RACE.runHeat,
    seq: 1,
    elapsed_time: "01:00.00",
    is_placeholder: false,
    device_id: "another-phone",
    captured_at: "2026-09-28T10:01:00.000Z",
    voided: false,
    void_reason: null,
    ...fields,
  };
}

function timeOf(row: AnyCapture): string {
  return "elapsed_time" in row ? row.elapsed_time : "no time";
}

/** Like "#2 01:00.00 operator undo", in the order of the times. */
function times(rows: AnyCapture[]): string[] {
  return rows
    .map((row) => {
      const number = "seq" in row ? row.seq : row.position;
      return { time: timeOf(row), text: label(number, timeOf(row), row) };
    })
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((row) => row.text);
}

/** Like "#1 skip filled", by position with the voided ones first. */
function positions(rows: PositionCapture[]): string[] {
  return rows
    .toSorted(
      (a, b) => a.position - b.position || Number(b.voided) - Number(a.voided),
    )
    .map((row) => label(row.position, `${row.athlete_no ?? "skip"}`, row));
}

function label(number: number, what: string, row: AnyCapture): string {
  return `#${number} ${what}${row.voided ? ` ${row.void_reason}` : ""}`;
}
