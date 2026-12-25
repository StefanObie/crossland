import { describe, expect, it, vi } from "vitest";

import {
  fakeServer,
  newPhone,
  nextTry,
  nothingUnderWay,
  openTimes,
  RACE,
  storeOn,
  setUpFakePhone,
} from "./testing";

setUpFakePhone();

const NOTE = {
  ...RACE,
  screen: "timer" as const,
  anchor: 2,
  body: "Two finished together",
};

describe("an Operator note", () => {
  it("arrives exactly once when it was written without a signal", async () => {
    const server = fakeServer();
    const store = storeOn(newPhone(), server);
    await openTimes(store, server);
    server.offline = true;
    await store.notes.add(NOTE);
    await nothingUnderWay(server);
    expect(server.notes()).toEqual([]);

    // It arrives, but the phone never hears so and sends it again.
    server.offline = false;
    server.loseReplies = true;
    await nextTry(server);
    server.loseReplies = false;
    await nextTry(server);

    expect(server.notes()).toEqual([
      expect.objectContaining({
        league_id: 1,
        run_heat: 3,
        screen: "timer",
        anchor: 2,
        body: "Two finished together",
        device_id: "test-phone",
      }),
    ]);
    const sends = () => server.calls.filter((call) => call === "notes");
    const sent = sends().length;
    await nextTry(server);
    expect(sends()).toHaveLength(sent);
  });

  it("is sent after a reload, from a screen of another heat", async () => {
    const server = fakeServer();
    const phone = newPhone();
    const store = storeOn(phone, server);
    const screen = await openTimes(store, server);
    server.offline = true;
    await store.notes.add(NOTE);
    await nothingUnderWay(server);
    screen.close();

    server.offline = false;
    await openTimes(storeOn(phone, server), server, { ...RACE, runHeat: 4 });

    await vi.waitFor(() => expect(server.notes()).toHaveLength(1));
  });
});
