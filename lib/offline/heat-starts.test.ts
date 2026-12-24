import { describe, expect, it, vi } from "vitest";

import {
  fakeServer,
  loaded,
  newPhone,
  nextTry,
  nothingUnderWay,
  openHeatStart,
  openTimes,
  storeOn,
  setUpFakePhone,
  type FakeServer,
  type Phone,
  type ServerHeat,
} from "./testing";

setUpFakePhone();

const EARLIER = "2026-09-28T10:00:00.000Z";
const LATER = "2026-09-28T10:05:00.000Z";
const CLOSE = "2026-09-28T10:30:00.000Z";

describe("two phones that start a heat", () => {
  it("both show the first start after a reload", async () => {
    const server = fakeServer();
    const first = newPhone();
    const second = newPhone();
    const one = await openTimer(first, server);
    const two = await openTimer(second, server);

    await one.start(EARLIER);
    await nothingUnderWay(server);
    await two.start(LATER);
    await nothingUnderWay(server);
    expect(server.heat()?.started_at).toBe(EARLIER);

    for (const [screen, phone] of [
      [one, first],
      [two, second],
    ] as const) {
      screen.close();
      const reloaded = await openTimer(phone, server);
      await nothingUnderWay(server);
      expect(reloaded.startedAt()).toBe(EARLIER);
    }
  });

  it("shows the first start on a reload that has yet to send the second", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openTimer(phone, server);
    server.offline = true;
    await screen.start(LATER);
    await nothingUnderWay(server);
    screen.close();

    server.offline = false;
    server.setHeat({ started_at: EARLIER, device_id: "another-phone" });
    // The start is still on its way while the screen loads.
    const letThrough = server.hold("insertHeat");
    const store = storeOn(phone, server);
    await openTimes(store, server);
    const reloaded = await loaded(openHeatStart(store, server.heat()));
    expect(reloaded.startedAt()).toBe(LATER);
    letThrough();

    await vi.waitFor(() => expect(reloaded.startedAt()).toBe(EARLIER));
  });
});

describe("a Reset", () => {
  it("survives a reload and reaches the server", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openStarted(phone, server);
    server.offline = true;
    await screen.reset();
    expect(screen.startedAt()).toBe(null);
    await nothingUnderWay(server);

    // The page still comes with the start that was reset.
    const reloaded = await reload(screen, phone, server);
    await nothingUnderWay(server);
    expect(reloaded.startedAt()).toBe(null);

    server.offline = false;
    await nextTry(server);
    expect(server.heat()).toBe(null);
    expect(reloaded.startedAt()).toBe(null);
  });

  it("followed by a new start survives a reload and reaches the server", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openStarted(phone, server);
    server.offline = true;
    await screen.reset();
    await screen.start(LATER);
    await nothingUnderWay(server);

    const reloaded = await reload(screen, phone, server);
    await nothingUnderWay(server);
    expect(reloaded.startedAt()).toBe(LATER);

    server.offline = false;
    await nextTry(server);
    expect(server.heat()?.started_at).toBe(LATER);
  });

  it("stays undone by a page's old start once it has been sent", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openStarted(phone, server);
    const oldPage = server.heat();
    await screen.reset();
    await nothingUnderWay(server);
    expect(server.heat()).toBe(null);
    screen.close();

    server.offline = true;
    const reopened = await loaded(
      openHeatStart(storeOn(phone, server), oldPage),
    );

    expect(reopened.startedAt()).toBe(null);
  });

  it("is kept while someone who isn't on the League team is signed in", async () => {
    const server = fakeServer();
    const screen = await openStarted(newPhone(), server);
    server.outsider = true;
    await screen.reset();
    await screen.start(LATER);
    await nextTry(server);
    expect(server.heat()?.started_at).toBe(EARLIER);

    server.outsider = false;
    await nextTry(server);
    expect(server.heat()?.started_at).toBe(LATER);
  });

  it("with nothing to remove leaves another phone's newer start", async () => {
    const server = fakeServer();
    const screen = await openTimer(newPhone(), server);
    server.offline = true;
    await screen.start(EARLIER);
    await screen.reset();
    await nothingUnderWay(server);

    server.offline = false;
    const letThrough = server.hold("seesLeague");
    server.calls.length = 0;
    vi.advanceTimersToNextTimer();
    await vi.waitFor(() => expect(server.calls).toContain("seesLeague"));
    server.setHeat({ started_at: LATER, device_id: "another-phone" });
    letThrough();
    await nextTry(server);

    expect(server.heat()?.started_at).toBe(LATER);
  });

  it("doesn't hide a start that another phone made since", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openStarted(phone, server);
    await screen.reset();
    await nothingUnderWay(server);
    screen.close();
    server.setHeat({ started_at: LATER, device_id: "another-phone" });

    // The page has it, and the phone gets no answer of its own.
    const page = server.heat();
    server.offline = true;
    const reopened = await loaded(openHeatStart(storeOn(phone, server), page));

    expect(reopened.startedAt()).toBe(LATER);
  });

  it("is kept when the server removes nothing for this Member", async () => {
    const server = fakeServer();
    const screen = await openStarted(newPhone(), server);
    server.forbidReset = true;
    await screen.reset();
    await screen.start(LATER);
    await nextTry(server);
    expect(server.heat()?.started_at).toBe(EARLIER);

    server.forbidReset = false;
    await nextTry(server);
    expect(server.heat()?.started_at).toBe(LATER);
  });
});

describe("a change made while an earlier one is being sent", () => {
  it("sends a Reset made while the start is being sent", async () => {
    const server = fakeServer();
    const screen = await openTimer(newPhone(), server);
    const letThrough = server.hold("insertHeat");
    await screen.start(EARLIER);
    await vi.waitFor(() => expect(server.calls).toContain("insertHeat"));

    await screen.reset();
    letThrough();
    await nothingUnderWay(server);

    expect(server.heat()).toBe(null);
  });

  it("sends a new start made while the first one is being sent", async () => {
    const server = fakeServer();
    const screen = await openTimer(newPhone(), server);
    const letThrough = server.hold("insertHeat");
    await screen.start(EARLIER);
    await vi.waitFor(() => expect(server.calls).toContain("insertHeat"));

    await screen.reset();
    await screen.start(LATER);
    letThrough();
    await nothingUnderWay(server);

    expect(server.heat()?.started_at).toBe(LATER);
  });

  it("sends a new start made while the Reset is being sent", async () => {
    const server = fakeServer();
    const screen = await openStarted(newPhone(), server);
    const letThrough = server.hold("resetHeat");
    await screen.reset();
    await vi.waitFor(() => expect(server.calls).toContain("resetHeat"));

    await screen.start(LATER);
    letThrough();
    await nothingUnderWay(server);

    expect(server.heat()?.started_at).toBe(LATER);
  });
});

describe("a heat that was Closed", () => {
  const closed: ServerHeat = {
    started_at: EARLIER,
    device_id: "test-phone",
    closed_at: CLOSE,
  };

  it.each([false, true])(
    "keeps its close and start after a Reset (with a new start: %s)",
    async (startsAgain) => {
      const server = fakeServer();
      const phone = newPhone();
      const screen = await openStarted(phone, server);
      server.offline = true;
      await screen.reset();
      if (startsAgain) await screen.start(LATER);
      await nothingUnderWay(server);
      server.setHeat(closed);

      server.offline = false;
      await nextTry(server);
      expect(server.heat()).toEqual(closed);

      // It counts as sent: the phone doesn't reset the heat once it reopens.
      server.setHeat({ ...closed, closed_at: null });
      await nextTry(server);
      expect(server.heat()?.started_at).toBe(EARLIER);
      const reloaded = await reload(screen, phone, server);
      await vi.waitFor(() => expect(reloaded.startedAt()).toBe(EARLIER));
    },
  );

  it("takes a start that had none once it is reopened", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const screen = await openTimer(phone, server);
    server.offline = true;
    await screen.start(EARLIER);
    await nothingUnderWay(server);
    server.setHeat({ closed_at: CLOSE });

    server.offline = false;
    await nextTry(server);
    expect(server.heat()?.started_at).toBe(null);
    const reloaded = await reload(screen, phone, server);
    await nothingUnderWay(server);
    expect(reloaded.startedAt()).toBe(EARLIER);

    server.setHeat({});
    await nextTry(server);
    expect(server.heat()?.started_at).toBe(EARLIER);
  });
});

describe("opening a heat's start", () => {
  it("shows another phone's start once the server answers", async () => {
    const server = fakeServer();
    server.setHeat({ started_at: EARLIER, device_id: "another-phone" });

    const screen = await openTimer(newPhone(), server, null);

    await vi.waitFor(() => expect(screen.startedAt()).toBe(EARLIER));
  });

  it("keeps a start made before the server answered", async () => {
    const server = fakeServer();
    const letThrough = server.hold("readHeat");
    const screen = await openTimer(newPhone(), server, null);
    await vi.waitFor(() => expect(server.calls).toContain("readHeat"));

    await screen.start(LATER);
    letThrough();
    await nothingUnderWay(server);

    expect(screen.startedAt()).toBe(LATER);
  });
});

/** A Timer screen: its times, which keep the phone sending, and its start. */
async function openTimer(
  phone: Phone,
  server: FakeServer,
  pageHeat: ServerHeat | null = server.heat(),
) {
  const store = storeOn(phone, server);
  const times = await openTimes(store, server);
  const start = await loaded(openHeatStart(store, pageHeat));
  return {
    ...start,
    close: () => {
      times.close();
      start.close();
    },
  };
}

/** A Timer screen of a heat it started at `EARLIER`, which the server has. */
async function openStarted(phone: Phone, server: FakeServer) {
  const screen = await openTimer(phone, server);
  await screen.start(EARLIER);
  await nothingUnderWay(server);
  expect(server.heat()?.started_at).toBe(EARLIER);
  return screen;
}

async function reload(
  screen: { close: () => void },
  phone: Phone,
  server: FakeServer,
) {
  screen.close();
  return openTimer(phone, server);
}
