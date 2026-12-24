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
} from "./testing";

setUpFakePhone();

const ANOTHER_HEAT = { ...RACE, runHeat: 4 };

describe("any open Capture screen", () => {
  it("sends everything the phone holds, from any heat", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const store = storeOn(phone, server);
    const times = await openTimes(store, server);
    const start = await loaded(openHeatStart(store, null));
    server.offline = true;
    await start.start("2026-09-28T10:00:00.000Z");
    await press(times, "01:00.00");
    await store.notes.add({
      ...RACE,
      screen: "timer",
      anchor: 1,
      body: "Late start",
    });
    await nothingUnderWay(server);
    times.close();
    start.close();

    // Only the Position screen, of another heat.
    server.offline = false;
    await openPositions(storeOn(phone, server), server, ANOTHER_HEAT);

    await vi.waitFor(() => {
      expect(server.shown()).toEqual(["#1 01:00.00"]);
      expect(server.notes()).toHaveLength(1);
      expect(server.heat()?.started_at).toBe("2026-09-28T10:00:00.000Z");
    });
  });

  it("isn't held back by a slow request for something else", async () => {
    const server = fakeServer();
    const store = storeOn(newPhone(), server);
    const times = await openTimes(store, server);
    const start = await loaded(openHeatStart(store, null));
    const letThrough = server.hold("insertHeat");
    await start.start("2026-09-28T10:00:00.000Z");

    await press(times, "01:00.00");

    await vi.waitFor(() => expect(server.shown()).toEqual(["#1 01:00.00"]));
    expect(server.heat()).toBe(null);
    letThrough();
  });

  it("is the only thing that keeps the phone trying", async () => {
    const server = fakeServer();
    const store = storeOn(newPhone(), server);
    const times = await openTimes(store, server);
    const positions = await openPositions(store, server);
    expect(vi.getTimerCount()).toBe(1);

    times.close();
    expect(vi.getTimerCount()).toBe(1);
    positions.close();
    expect(vi.getTimerCount()).toBe(0);
  });
});
