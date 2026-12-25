import { describe, expect, it, vi } from "vitest";

import {
  fakeServer,
  newPhone,
  nothingUnderWay,
  openTimes,
  press,
  storeOn,
  setUpFakePhone,
  watchUnsent,
  type FakeServer,
} from "./testing";

setUpFakePhone();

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
    expect(unsent.everShown()).toEqual([]);

    // The newest has only just been made, and counts too.
    await press(times, "01:09.00");
    await seconds(2, server);
    expect(unsent.shown()).toBe(3);
  });
});
