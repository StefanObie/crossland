import { execFileSync } from "node:child_process";

import { expect, test, type Locator, type Page } from "@playwright/test";

// The seeded heat that hasn't started, with athletes 90021 to 90028.
const LEAGUE_ID = 1;
const RUN_HEAT = 3;
const inHeat = `league_id = ${LEAGUE_ID} and run_heat = ${RUN_HEAT}`;

// The phone tries every 5 seconds. The rest is for the database to answer.
const TWO_SWEEPS = 12_000;

type CaptureTable = "time_capture" | "position_capture";

// Before each test too, because a run that was stopped leaves its rows.
test.beforeEach(clearHeat);
test.afterAll(clearHeat);

test.describe("Timer screen", () => {
  test.use({ storageState: signedInAs("timekeeper") });

  test("presses made offline arrive exactly once", async ({ page: phone }) => {
    const start = phone.getByRole("button", { name: "Start heat" });
    const press = phone.getByRole("button", { name: "Record finish" });
    const missed = phone.getByRole("button", { name: "Missed finish" });
    await openHeat(phone, "timer");
    await expect(start).toBeEnabled();

    let first = "";
    let second = "";
    let undone = "";
    let third = "";

    await test.step("The signal drops before the heat starts", async () => {
      await phone.context().setOffline(true);
      await start.click();
      await press.click();
      first = await timeOf(row(phone, "#1 "));
      await missed.click();
      second = await timeOf(row(phone, "#2 "));
      await press.click();
      undone = await timeOf(row(phone, "#3 "));
      await undo(phone, "#3 ");
      await press.click();
      third = await timeOf(row(phone, "#3 "));

      expect(timeCaptures()).toEqual([]);
      expect(heatStarts()).toBe(0);
    });

    await test.step("The signal returns", async () => {
      await reconnect(phone, "time_capture");
      await expect.poll(timeCaptures).toEqual([
        [1, first, "finish", "active"],
        [2, second, "missed", "active"],
        [3, undone, "finish", "operator undo"],
        [3, third, "finish", "active"],
      ]);
      await expect.poll(heatStarts).toBe(1);
    });

    await test.step("A capture that had arrived is voided offline", async () => {
      await phone.context().setOffline(true);
      await undo(phone, "#3 ");
      expect(timeCaptures()[3]).toEqual([3, third, "finish", "active"]);

      await reconnect(phone, "time_capture");
      await expect.poll(timeCaptures).toEqual([
        [1, first, "finish", "active"],
        [2, second, "missed", "active"],
        [3, undone, "finish", "operator undo"],
        [3, third, "finish", "operator undo"],
      ]);
    });
  });

  test("a time undone while it is being sent is voided", async ({
    page: phone,
  }) => {
    const start = phone.getByRole("button", { name: "Start heat" });
    const press = phone.getByRole("button", { name: "Record finish" });
    await openHeat(phone, "timer");
    await expect(start).toBeEnabled();
    await phone.context().setOffline(true);
    await start.click();
    await press.click();
    const kept = await timeOf(row(phone, "#1 "));
    await press.click();
    const undone = await timeOf(row(phone, "#2 "));

    const sent = recordSentTimes(phone);
    const { held, letThrough } = await holdBackNext(phone, "time_capture");
    await phone.context().setOffline(false);
    await held;
    await undo(phone, "#2 ");
    expect(timeCaptures()).toEqual([]);
    letThrough();

    await expect.poll(timeCaptures, { timeout: TWO_SWEEPS }).toEqual([
      [1, kept, "finish", "active"],
      [2, undone, "finish", "operator undo"],
    ]);

    // The next press sends everything the phone still has to send.
    await press.click();
    const next = await timeOf(row(phone, "#2 "));
    await expect.poll(timeCaptures).toEqual([
      [1, kept, "finish", "active"],
      [2, undone, "finish", "operator undo"],
      [2, next, "finish", "active"],
    ]);
    await expect.poll(() => sent).toEqual([[kept, undone], [undone], [next]]);
  });
});

test.describe("Position screen", () => {
  test.use({ storageState: signedInAs("placer") });

  test("scans and Skips made offline arrive exactly once", async ({
    page: phone,
  }) => {
    await openHeat(phone, "position");
    await expect(phone.getByRole("button", { name: "Record" })).toBeEnabled();

    await test.step("The signal drops before the first scan", async () => {
      await phone.context().setOffline(true);
      await enterAthlete(phone, 90021);
      await expect(row(phone, "#1 90021")).toBeVisible();
      await phone.getByRole("button", { name: "Skip" }).click();
      await expect(row(phone, "#2 skip")).toBeVisible();
      await enterAthlete(phone, 90022);
      await expect(row(phone, "#3 90022")).toBeVisible();
      await enterAthlete(phone, 90023);
      await undo(phone, "#4 90023");
      await enterAthlete(phone, 90024);
      await expect(row(phone, "#4 90024")).toBeVisible();

      expect(positionCaptures()).toEqual([]);
    });

    const arrived = [
      [1, 90021, "active"],
      [2, null, "active"],
      [3, 90022, "active"],
      [4, 90023, "operator undo"],
      [4, 90024, "active"],
    ];
    await test.step("The signal returns", async () => {
      await reconnect(phone, "position_capture");
      await expect.poll(positionCaptures).toEqual(arrived);
    });

    // A Fill voids the Skip and records the athlete at its position.
    await test.step("A Skip that had arrived is filled offline", async () => {
      await phone.context().setOffline(true);
      await row(phone, "#2 skip").getByRole("button", { name: "Fill" }).click();
      await enterAthlete(phone, 90023);
      await expect(row(phone, "#2 90023")).toBeVisible();
      expect(positionCaptures()).toEqual(arrived);

      await reconnect(phone, "position_capture");
      await expect.poll(positionCaptures).toEqual([
        [1, 90021, "active"],
        [2, null, "filled"],
        [3, 90022, "active"],
        [4, 90023, "operator undo"],
        [4, 90024, "active"],
        [2, 90023, "active"],
      ]);
    });
  });
});

function signedInAs(role: string) {
  return async (
    { baseURL }: { baseURL: string | undefined },
    provide: (state: SignedInState) => Promise<void>,
  ) => {
    // Imported here, because Playwright can't load an ES module at the top.
    const { signedInState } = await import("../scripts/sign-in.mjs");
    await provide(await signedInState(role, baseURL));
  };
}

type SignedInState = Awaited<
  ReturnType<(typeof import("../scripts/sign-in.mjs"))["signedInState"]>
>;

async function openHeat(phone: Page, screen: "timer" | "position") {
  const [league] = query<{ association_id: number }>(
    `select association_id from league where id = ${LEAGUE_ID}`,
  );
  await phone.goto(
    `/associations/${league.association_id}/leagues/${LEAGUE_ID}/${screen}/${RUN_HEAT}`,
  );
}

/**
 * Brings the signal back, and drops it once more at the worst moment: the
 * database has the captures, but the phone never hears so and sends them again.
 * Returns when they have arrived for the second time.
 */
async function reconnect(phone: Page, table: CaptureTable) {
  const address = `**/rest/v1/${table}*`;
  await phone.route(
    address,
    async (route) => {
      const answer = await route.fetch();
      expect(answer.ok(), await answer.text()).toBe(true);
      await route.abort();
    },
    { times: 1 },
  );
  // Well over the 5 seconds between two tries of the phone.
  const sentAgain = phone.waitForResponse(address, { timeout: 20_000 });
  await phone.context().setOffline(false);
  expect((await sentAgain).ok()).toBe(true);
}

/**
 * Holds back the next request that sends captures, like a slow signal does.
 * `held` resolves once the phone has sent it, and `letThrough` lets it go on.
 */
async function holdBackNext(phone: Page, table: CaptureTable) {
  let isHeld = () => {};
  const held = new Promise<void>((resolve) => (isHeld = resolve));
  let letThrough = () => {};
  const released = new Promise<void>((resolve) => (letThrough = resolve));
  await phone.route(
    `**/rest/v1/${table}*`,
    async (route) => {
      isHeld();
      await released;
      await route.continue();
    },
    { times: 1 },
  );
  return { held, letThrough };
}

/** The times in each request that reaches the server from now on. */
function recordSentTimes(phone: Page): string[][] {
  const sent: string[][] = [];
  phone.on("requestfinished", (request) => {
    if (request.method() !== "POST") return;
    if (!request.url().includes("/rest/v1/time_capture")) return;
    const times: { elapsed_time: string }[] = request.postDataJSON();
    sent.push(times.map((t) => t.elapsed_time));
  });
  return sent;
}

/** The capture on the screen that starts with `text`, like "#2 skip". */
function row(phone: Page, text: string): Locator {
  return phone.getByRole("listitem").filter({ hasText: text });
}

async function timeOf(capture: Locator): Promise<string> {
  await expect(capture).toBeVisible();
  const time = /\d{2}:\d{2}\.\d{2}/.exec(await capture.innerText());
  return time?.[0] ?? "no time";
}

async function undo(phone: Page, text: string) {
  await row(phone, text).getByRole("button", { name: "Undo" }).click();
  await phone
    .getByRole("alertdialog")
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(row(phone, text)).toBeHidden();
}

/** Typed instead of scanned, because the test has no camera. */
async function enterAthlete(phone: Page, athleteNo: number) {
  await phone.getByPlaceholder("Athlete number").fill(`${athleteNo}`);
  await phone.getByRole("button", { name: "Record" }).click();
}

/** The heat's time captures in the database, in the order they were made. */
function timeCaptures() {
  return query<{
    seq: number;
    elapsed_time: string;
    is_placeholder: boolean;
    voided: boolean;
    void_reason: string | null;
  }>(`select * from time_capture where ${inHeat} order by captured_at, id`).map(
    (c) => [
      c.seq,
      c.elapsed_time,
      c.is_placeholder ? "missed" : "finish",
      c.voided ? c.void_reason : "active",
    ],
  );
}

/** The heat's position captures in the database, in the order they were made. */
function positionCaptures() {
  return query<{
    position: number;
    athlete_no: number | null;
    voided: boolean;
    void_reason: string | null;
  }>(
    `select * from position_capture where ${inHeat} order by scanned_at, id`,
  ).map((c) => [c.position, c.athlete_no, c.voided ? c.void_reason : "active"]);
}

function heatStarts(): number {
  return query(
    `select 1 from league_race where ${inHeat} and started_at is not null`,
  ).length;
}

/** Puts the heat back to not started, as the seed data has it. */
function clearHeat() {
  for (const table of ["time_capture", "position_capture", "league_race"]) {
    runSql(`delete from ${table} where ${inHeat}`);
  }
}

function query<Row>(select: string): Row[] {
  return JSON.parse(runSql(select));
}

/**
 * Runs SQL on the local database. The tests can't go through the API: it lets
 * nobody delete a capture. Without `--agent no`, the output has another shape
 * when an AI agent runs the tests.
 */
function runSql(sql: string): string {
  return execFileSync(
    "npx",
    ["supabase", "db", "query", "--agent", "no", "--output", "json", sql],
    { stdio: ["ignore", "pipe", "pipe"] },
  ).toString();
}
