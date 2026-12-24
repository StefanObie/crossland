import { execFileSync } from "node:child_process";

import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";

// The seeded heat that hasn't started, with athletes 90021 to 90028.
const LEAGUE_ID = 1;
const RUN_HEAT = 3;
const inHeat = `league_id = ${LEAGUE_ID} and run_heat = ${RUN_HEAT}`;

// The phone tries every 5 seconds. The rest is for the database to answer.
const TWO_SWEEPS = 12_000;

// How long the first of two starts runs, to tell their clocks apart.
const FIRST_CLOCK_MS = 5000;

type CaptureTable = "time_capture" | "position_capture";

const HEAT_START = "**/rest/v1/league_race*";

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

  test("a Reset that hasn't been sent survives a reload", async ({
    page: phone,
  }) => {
    await openHeat(phone, "timer");
    await startHeat(phone);
    await expect.poll(heatStarts).toBe(1);

    await phone.route(HEAT_START, (route) =>
      route.request().method() === "DELETE" ? route.abort() : route.fallback(),
    );
    await resetHeat(phone);
    await phone.reload();
    await expect(notStarted(phone)).toBeVisible();
    await expect(startButton(phone)).toBeEnabled();
    expect(heatStarts()).toBe(1);

    // The page still gets the old start from the server on this reload.
    await phone.unroute(HEAT_START);
    await phone.reload();
    await expect(startButton(phone)).toBeEnabled();
    await expect.poll(heatStarts, { timeout: TWO_SWEEPS }).toBe(0);
    await expect(notStarted(phone)).toBeVisible();

    // Next.js keeps the page, with that old start, for when they come back.
    await phone.getByRole("link", { name: "Previous heat" }).click();
    await expect(phone.getByRole("button", { name: "Heat 2" })).toBeVisible();
    // The screen asks for this again on the way back. By the time the answer
    // is there, the phone's own storage has been read too.
    const isBack = phone.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        response.url().includes(`run_heat=eq.${RUN_HEAT}`),
    );
    await phone.goBack();
    await isBack;
    await expect(startButton(phone)).toBeEnabled();
    await expect(notStarted(phone)).toBeVisible();
  });

  test("a new start after a Reset made offline reaches other phones", async ({
    page: phone,
    browser,
  }) => {
    await openHeat(phone, "timer");
    await startHeat(phone);
    await expect.poll(heatStarts).toBe(1);
    // This one has the old start stored when it opens the heat again.
    const other = await openAnotherPhone(browser);
    await openHeat(other, "timer");
    await expect
      .poll(() => clockMs(other), { timeout: 30_000 })
      .toBeGreaterThan(FIRST_CLOCK_MS);

    await phone.context().setOffline(true);
    await resetHeat(phone);
    const pressedAt = await startHeat(phone);
    expect(startedAt()).toBeLessThan(pressedAt);

    await phone.context().setOffline(false);
    await expect
      .poll(startedAt, { timeout: TWO_SWEEPS })
      .toBeGreaterThanOrEqual(pressedAt);

    const third = await openAnotherPhone(browser);
    for (const opened of [other, third]) {
      await openHeat(opened, "timer");
      await expect
        .poll(() => shownStart(opened))
        .toBeGreaterThanOrEqual(pressedAt);
      await opened.context().close();
    }
  });

  test("a Reset made while the start is being sent is sent too", async ({
    page: phone,
  }) => {
    await openHeat(phone, "timer");
    const { held, letThrough } = await holdBackNext(phone, "league_race");
    const resetSent = heatStartAnswer(phone, "DELETE");
    await startHeat(phone);
    await held;
    await resetHeat(phone);
    letThrough();

    await resetSent;
    expect(heatStarts()).toBe(0);
  });

  test("a new start made while the first one is being sent replaces it", async ({
    page: phone,
  }) => {
    await openHeat(phone, "timer");
    const { held, letThrough } = await holdBackNext(phone, "league_race");
    await startHeat(phone);
    await held;
    await resetHeat(phone);
    const pressedAt = await startHeat(phone);
    letThrough();

    await expect
      .poll(startedAt, { timeout: TWO_SWEEPS })
      .toBeGreaterThanOrEqual(pressedAt);
  });

  test("a new start made while the Reset is being sent is sent too", async ({
    page: phone,
  }) => {
    await openHeat(phone, "timer");
    await startHeat(phone);
    await expect.poll(heatStarts).toBe(1);

    const { held, letThrough } = await holdBackNext(
      phone,
      "league_race",
      "DELETE",
    );
    await resetHeat(phone);
    await held;
    const pressedAt = await startHeat(phone);
    letThrough();

    await expect
      .poll(startedAt, { timeout: TWO_SWEEPS })
      .toBeGreaterThanOrEqual(pressedAt);
  });

  test("the first start wins when two phones start the same heat", async ({
    page: phone,
    browser,
  }) => {
    const other = await openAnotherPhone(browser);
    await openHeat(phone, "timer");
    await openHeat(other, "timer");
    await expect(startButton(other)).toBeEnabled();
    await startHeat(phone);
    await expect.poll(heatStarts).toBe(1);
    const first = startedAt();

    const sent = heatStartAnswer(other, "PATCH");
    await startHeat(other);
    await sent;
    expect(startedAt()).toBe(first);
    await other.context().close();
  });

  for (const startsAgain of [false, true]) {
    const change = startsAgain ? "a Reset and a new start" : "a Reset";
    test(`${change} sent after the heat was Closed changes nothing`, async ({
      page: phone,
    }) => {
      await openHeat(phone, "timer");
      await startHeat(phone);
      await expect.poll(heatStarts).toBe(1);

      await phone.context().setOffline(true);
      await resetHeat(phone);
      if (startsAgain) await startHeat(phone);
      runSql(
        `update league_race set closed_at = now(), closed_by = 'official@example.com' where ${inHeat}`,
      );
      const closed = heatRow();

      const sent = heatStartAnswer(phone, startsAgain ? "PATCH" : "DELETE");
      await phone.context().setOffline(false);
      await sent;
      expect(heatRow()).toEqual(closed);

      const [{ ms }] = query<{ ms: number }>(
        `select (extract(epoch from closed_at - started_at) * 1000)::float8 as ms from league_race where ${inHeat}`,
      );
      await phone.reload();
      // The screen shows hundredths of a second.
      await expect
        .poll(async () => Math.abs((await clockMs(phone)) - ms))
        .toBeLessThan(20);
    });
  }

  test("a start sent while the heat is Closed arrives once it is reopened", async ({
    page: phone,
  }) => {
    await openHeat(phone, "timer");
    await phone.context().setOffline(true);
    const pressedAt = await startHeat(phone);
    const shownBy = Date.now();
    // Saving a Reconciliation for a heat without a start makes this row.
    runSql(
      `insert into league_race (league_id, run_heat, closed_at, closed_by) values (${LEAGUE_ID}, ${RUN_HEAT}, now(), 'official@example.com')`,
    );
    const closed = heatRow();

    const sent = heatStartAnswer(phone, "PATCH");
    await phone.context().setOffline(false);
    await sent;
    expect(heatRow()).toEqual(closed);

    // Opening the heat again must not replace the start with the server's.
    await phone.reload();
    await heatStartAnswer(phone, "PATCH");
    expect(heatRow()).toEqual(closed);

    runSql(
      `update league_race set closed_at = null, closed_by = null where ${inHeat}`,
    );
    await expect.poll(heatStarts, { timeout: TWO_SWEEPS }).toBe(1);
    expect(startedAt()).toBeGreaterThanOrEqual(pressedAt);
    expect(startedAt()).toBeLessThanOrEqual(shownBy);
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
 * Voided captures go in a request of their own, so that happens to each request.
 * Returns when they have all arrived for the second time.
 */
async function reconnect(phone: Page, table: CaptureTable) {
  const address = `**/rest/v1/${table}*`;
  const lost = new Set<string>();
  const sentAgain = new Set<string>();
  await phone.route(address, async (route) => {
    const captures = route.request().postData() ?? "";
    const answer = await route.fetch();
    expect(answer.ok(), await answer.text()).toBe(true);
    if (lost.has(captures)) {
      sentAgain.add(captures);
      return route.fulfill({ response: answer });
    }
    lost.add(captures);
    await route.abort();
  });
  await phone.context().setOffline(false);
  // Well over the 5 seconds between two tries of the phone.
  await expect
    .poll(() => lost.size > 0 && sentAgain.size === lost.size, {
      timeout: 20_000,
    })
    .toBe(true);
  await phone.unroute(address);
}

/** Another phone of the same Timekeeper. */
async function openAnotherPhone(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

function startButton(phone: Page): Locator {
  return phone.getByRole("button", { name: "Start heat" });
}

/** Only the one in sight: Next.js can keep another heat's screen hidden. */
function notStarted(phone: Page): Locator {
  return phone.getByText("Not started").filter({ visible: true });
}

/** Presses Start heat, and returns a time just before the press. */
async function startHeat(phone: Page): Promise<number> {
  await expect(startButton(phone)).toBeEnabled();
  const before = Date.now();
  await startButton(phone).click();
  await expect(phone.getByText("Elapsed")).toBeVisible();
  return before;
}

async function resetHeat(phone: Page) {
  const reset = phone.getByRole("button", { name: "Reset" });
  await reset.click();
  await phone
    .getByRole("dialog")
    .getByRole("button", { name: "Reset" })
    .click();
  await expect(notStarted(phone)).toBeVisible();
}

/** The clock on the Timer screen, or 0 when it shows no time. */
async function clockMs(phone: Page): Promise<number> {
  const clock = phone.getByText(/^\d{2}:\d{2}\.\d{2}$/);
  if ((await clock.count()) !== 1) return 0;
  const text = await clock.innerText();
  const [minutes, seconds] = text.split(":").map(Number);
  return minutes * 60_000 + seconds * 1000;
}

/** When the heat started, going by the clock on the screen, or 0. */
async function shownStart(phone: Page): Promise<number> {
  const elapsed = await clockMs(phone);
  return elapsed === 0 ? 0 : Date.now() - elapsed;
}

/** The server's next answer to the phone changing the heat's start. */
async function heatStartAnswer(phone: Page, method: "DELETE" | "PATCH") {
  const answer = await phone.waitForResponse(
    (response) =>
      response.request().method() === method &&
      response.url().includes("/rest/v1/league_race"),
    { timeout: 30_000 },
  );
  expect(answer.ok()).toBe(true);
}

/**
 * Holds back the next request that sends a change, like a slow signal does.
 * `held` resolves once the phone has sent it, and `letThrough` lets it go on.
 */
async function holdBackNext(
  phone: Page,
  table: CaptureTable | "league_race",
  method: "POST" | "DELETE" = "POST",
) {
  let isHeld = () => {};
  const held = new Promise<void>((resolve) => (isHeld = resolve));
  let letThrough = () => {};
  const released = new Promise<void>((resolve) => (letThrough = resolve));
  let isFirst = true;
  await phone.route(`**/rest/v1/${table}*`, async (route) => {
    if (!isFirst || route.request().method() !== method) {
      return route.fallback();
    }
    isFirst = false;
    isHeld();
    await released;
    await route.continue();
  });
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

/** When the heat started, according to the database. */
function startedAt(): number {
  const [race] = query<{ ms: number }>(
    `select (extract(epoch from started_at) * 1000)::float8 as ms from league_race where ${inHeat}`,
  );
  return race?.ms ?? 0;
}

function heatRow() {
  return query(`select * from league_race where ${inHeat}`);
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
