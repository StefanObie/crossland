import { describe, expect, it, vi } from "vitest";

import {
  fakeServer,
  loaded,
  newPhone,
  nothingUnderWay,
  openHeatStart,
  openPositions,
  openTimes,
  press,
  RACE,
  storeOn,
  setUpFakePhone,
  watchUnsent,
  type FakeServer,
} from "./testing";

setUpFakePhone();

const ANOTHER_HEAT = { ...RACE, runHeat: 4 };

/** Lets time pass a second at a time, with the phone trying again meanwhile. */
async function seconds(count: number, server: FakeServer) {
  for (let i = 0; i < count; i++) {
    vi.advanceTimersByTime(1000);
    await nothingUnderWay(server);
  }
}

describe("the count of what hasn't been sent", () => {
  it("shows once something has waited for more than 10 seconds", async () => {
    const server = fakeServer();
    const store = storeOn(newPhone(), server);
    const times = await openTimes(store, server);
    const unsent = watchUnsent(store);
    server.offline = true;

    await press(times, "01:00.00");
    await press(times, "01:01.00");
    await seconds(9, server);
    expect(unsent.everShown()).toEqual([0]);

    // The newest has only just been made, and counts too.
    await press(times, "01:09.00");
    await seconds(2, server);
    expect(unsent.shown()).toBe(3);
  });

  it("never shows while everything arrives", async () => {
    const server = fakeServer();
    const store = storeOn(newPhone(), server);
    const times = await openTimes(store, server);
    const unsent = watchUnsent(store);

    for (let i = 0; i < 15; i++) {
      await press(times, `01:${10 + i}.00`);
      await seconds(1, server);
    }

    expect(server.times()).toHaveLength(15);
    expect(unsent.everShown()).toEqual([0]);
  });

  it("counts every kind of thing, from any heat", async () => {
    const server = fakeServer();
    const store = storeOn(newPhone(), server);
    const times = await openTimes(store, server);
    await press(times, "01:00.00");
    await nothingUnderWay(server);
    const start = await loaded(openHeatStart(store, null, ANOTHER_HEAT));
    const positions = await openPositions(store, server, ANOTHER_HEAT);
    const unsent = watchUnsent(store);
    server.offline = true;

    await times.race.void(times.id("01:00.00"), "operator undo");
    await seconds(11, server);
    expect(unsent.shown()).toBe(1);

    await positions.race.record({ athlete_no: 90001 });
    await vi.waitFor(() => expect(unsent.shown()).toBe(2));

    await start.start("2026-09-28T10:00:00.000Z");
    await vi.waitFor(() => expect(unsent.shown()).toBe(3));

    const note = { screen: "timer", anchor: 0, body: "Late start" } as const;
    await store.notes.add({ ...RACE, ...note });
    await vi.waitFor(() => expect(unsent.shown()).toBe(4));

    server.offline = false;
    await seconds(6, server);
    expect(unsent.shown()).toBe(0);
  });

  it("counts a time that was undone before it was sent once", async () => {
    const server = fakeServer();
    const store = storeOn(newPhone(), server);
    const times = await openTimes(store, server);
    const unsent = watchUnsent(store);
    server.offline = true;

    await press(times, "01:00.00");
    await seconds(8, server);
    await times.race.void(times.id("01:00.00"), "operator undo");
    // It has waited since it was recorded, not since it was undone.
    await seconds(3, server);

    expect(unsent.shown()).toBe(1);
  });

  it("counts a Reset, and a start made after it, as one", async () => {
    const server = fakeServer();
    server.setHeat({ started_at: "2026-09-28T10:00:00.000Z" });
    const store = storeOn(newPhone(), server);
    const start = await loaded(openHeatStart(store, server.heat()));
    await nothingUnderWay(server);
    const unsent = watchUnsent(store);
    server.offline = true;

    await start.reset();
    await seconds(11, server);
    expect(unsent.shown()).toBe(1);

    await start.start("2026-09-28T10:05:00.000Z");
    await nothingUnderWay(server);
    expect(unsent.shown()).toBe(1);
  });

  it("stays until everything has been sent", async () => {
    const server = fakeServer();
    const store = storeOn(newPhone(), server);
    const times = await openTimes(store, server);
    const positions = await openPositions(store, server);
    const unsent = watchUnsent(store);
    server.offline = true;
    await press(times, "01:00.00");
    await seconds(11, server);
    expect(unsent.shown()).toBe(1);

    // The time arrives, while a newer position is still on its way.
    server.offline = false;
    const letThrough = server.hold("positions");
    await positions.race.record({ athlete_no: 90001 });
    await vi.waitFor(() => expect(server.times()).toHaveLength(1));
    await vi.waitFor(() => expect(unsent.everShown()).toEqual([0, 1, 2, 1]));
    letThrough();

    await vi.waitFor(() => expect(unsent.shown()).toBe(0));
    expect(server.positions()).toHaveLength(1);
  });

  it("is still right after a reload", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const store = storeOn(phone, server);
    const times = await openTimes(store, server);
    server.offline = true;
    await press(times, "01:00.00");
    await press(times, "01:01.00");
    await seconds(11, server);
    times.close();

    const reloaded = storeOn(phone, server);
    await openTimes(reloaded, server);
    const unsent = watchUnsent(reloaded);

    // At once, not after another 10 seconds.
    const before = Date.now();
    await vi.waitFor(() => expect(unsent.shown()).toBe(2));
    expect(Date.now() - before).toBeLessThan(2000);
  });

  // Next.js keeps a screen that was left, and what it showed then.
  it("says that nothing waits to a screen that comes back", async () => {
    const server = fakeServer();
    const store = storeOn(newPhone(), server);
    const times = await openTimes(store, server);
    server.offline = true;
    await press(times, "01:00.00");
    const left = watchUnsent(store);
    await seconds(11, server);
    expect(left.shown()).toBe(1);
    left.close();
    server.offline = false;
    await seconds(6, server);

    const back = watchUnsent(store);

    await vi.waitFor(() => expect(back.everShown()).toEqual([0]));
  });

  it("keeps counting a Capture that the server refuses", async () => {
    const server = fakeServer();
    server.refuse = { time: "01:00.00", code: "42501" };
    const store = storeOn(newPhone(), server);
    const times = await openTimes(store, server);
    const unsent = watchUnsent(store);

    await press(times, "01:00.00");
    await press(times, "01:01.00");
    await seconds(11, server);

    expect(server.shown()).toEqual(["#2 01:01.00"]);
    expect(unsent.shown()).toBe(1);
  });
});
