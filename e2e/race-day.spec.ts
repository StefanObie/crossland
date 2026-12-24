import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";

import { leagueToday } from "../lib/leagues/today";
import { query, runSql } from "./run-sql";
import { signedInAs } from "./signed-in";

// Invented athletes, in the order they finish. The start list has them in
// another order, so a time that lands on the wrong athlete is noticed.
const FINISHERS = [
  {
    athleteNo: 90102,
    name: "Bruno Pretend",
    swimTime: "00:28.45",
    ageCategory: "U/15 BOYS",
    resultsTab: "Boys/Men",
  },
  {
    athleteNo: 90103,
    name: "Cora Madeup",
    swimTime: "00:44.10",
    ageCategory: "MASTERS 70+ WOMEN",
    resultsTab: "Girls/Ladies",
  },
  {
    athleteNo: 90101,
    name: "Ada Fictional",
    swimTime: "00:31.20",
    ageCategory: "U/15 GIRLS",
    resultsTab: "Girls/Ladies",
  },
];

// Given an age, so that there is a birth year the results could leak.
const AGED = { athleteNo: 90103, age: 75 };

test("a biathlon race day, from a new League to its public results", async ({
  browser,
  page: spectator,
  baseURL,
}) => {
  const today = leagueToday();
  // The database keeps the Leagues of earlier runs.
  const league = `Race day ${Date.now()}`;
  // Imported here, because Playwright can't load an ES module at the top.
  const { signedInState } = await import("../scripts/sign-in.mjs");
  const signedIn = await signedInState("admin", baseURL);

  await test.step("The Admin creates a League and imports its start list", async () => {
    const admin = await openPhone(browser, signedIn);
    await admin.goto("/associations");
    await admin.getByRole("button", { name: "New league" }).click();
    await admin.getByLabel("League name").fill(league);
    await admin.getByLabel("Date").fill(today);
    await admin.getByRole("button", { name: "Create league" }).click();

    const fileChooser = admin.waitForEvent("filechooser");
    await admin.getByRole("button", { name: "Browse for file" }).click();
    await (
      await fileChooser
    ).setFiles({
      name: "start-list.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(startListCsv()),
    });
    await admin.getByRole("button", { name: "Save", exact: true }).click();
    await expect(admin.getByText("3 athletes", { exact: true })).toBeVisible();

    await admin.getByRole("button", { name: "Correct age" }).click();
    await admin.getByLabel("Athlete number").fill(String(AGED.athleteNo));
    await admin.getByLabel("Age", { exact: true }).fill(String(AGED.age));
    await admin.getByRole("button", { name: "Save age" }).click();
    await expect(admin.getByText("Age corrected.")).toBeVisible();
  });

  // The phones stay open from here on, as they do at the finish: a capture
  // screen sends its captures for as long as it is open.
  const times = await test.step("The Timer records each finish", async () => {
    const timer = await openPhone(browser, signedIn);
    await openHeat(timer, league, "Timer");
    await timer.getByRole("button", { name: "Start heat" }).click();

    const recorded: string[] = [];
    for (const index of FINISHERS.keys()) {
      await timer.getByRole("button", { name: "Record finish" }).click();
      const capture = timer
        .getByRole("listitem")
        .filter({ hasText: `#${index + 1} ` });
      await expect(capture).toBeVisible();
      const time = /\d{2}:\d{2}\.\d{2}/.exec(await capture.innerText());
      recorded.push(time?.[0] ?? "no time");
    }
    await expect(timer.getByText("Finished 3 / 3")).toBeVisible();
    return recorded;
  });

  await test.step("The Position screen records who finished", async () => {
    const position = await openPhone(browser, signedIn);
    await openHeat(position, league, "Position");
    for (const [index, { athleteNo, name }] of FINISHERS.entries()) {
      await position.getByPlaceholder("Athlete number").fill(`${athleteNo}`);
      await position.getByRole("button", { name: "Record" }).click();
      await expect(
        position.getByText(`#${index + 1} ${athleteNo} ${name}`),
      ).toBeVisible();
    }
  });

  const official = await openPhone(browser, signedIn);
  let resultsAddress = "";

  await test.step("The Official saves the Reconciliation", async () => {
    await openHeat(official, league, "Reconcile");
    await expect(official.getByText("Run heat 1 ·")).toBeVisible();
    // The captures arrive from the other phones, and the screen asks for a
    // refresh to load them.
    const complete = official
      .getByRole("row")
      .filter({ has: official.getByText("OK", { exact: true }) });
    await expect(async () => {
      await official.reload();
      await expect(complete).toHaveCount(FINISHERS.length, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });

    // Opened before the save as well, because the results page is cached: the
    // save has to refresh it.
    const link = official.getByRole("link", { name: "View public results" });
    resultsAddress = (await link.getAttribute("href")) ?? "";
    await spectator.goto(resultsAddress);
    await expect(spectator.getByText("0 of 1 run heats closed")).toBeVisible();

    await official.getByRole("button", { name: "Save and close heat" }).click();
    await expect(
      official.getByText("Reconciliation saved. Heat closed."),
    ).toBeVisible();
    // Shows what was saved, and not what this phone still remembers.
    await official.reload();
    for (const [index, { athleteNo, name }] of FINISHERS.entries()) {
      await expect(
        official.getByRole("row", {
          name: `${index + 1} ${times[index]} #${athleteNo} ${name}`,
        }),
      ).toBeVisible();
    }
  });

  await test.step("The Medals screen opens for the League", async () => {
    await openScreen(official, league, "Medals");
    await expect(
      official.getByRole("heading", { name: "Medals", exact: true }),
    ).toBeVisible();
    // Only a League with a saved result has groups to give Medals to.
    await expect(
      official.getByRole("heading", { name: "Boys/Men · Under 15" }),
    ).toBeVisible();
  });

  await test.step("A spectator finds each finisher's time, and no birth year", async () => {
    const loaded = recordData(spectator);
    await spectator.goto(resultsAddress);
    await expect(
      spectator.getByRole("heading", { name: league }),
    ).toBeVisible();

    await expect(spectator.getByText("1 of 1 run heats closed")).toBeVisible();

    const shown: string[] = [];
    for (const [index, { name, resultsTab }] of FINISHERS.entries()) {
      await spectator.getByRole("button", { name: resultsTab }).click();
      await expect(
        spectator.getByRole("listitem").filter({ hasText: name }),
      ).toContainText(times[index]);
      shown.push(await spectator.locator("body").innerText());
    }

    const data = (await Promise.all(loaded)).join("\n");
    for (const { name } of FINISHERS) expect(data).toContain(name);

    // The year correct_athlete_age stores for this age (ADR 0007). Points can
    // hold the same digits, but always with decimals.
    const birthYear = Number(today.slice(0, 4)) - AGED.age;
    const leak = new RegExp(`birth|(?<![\\d.])${birthYear}(?![\\d.])`, "i");
    expect(shown.join("\n")).not.toMatch(leak);
    expect(data).not.toMatch(leak);
  });

  await test.step("A spectator finds the swim times an Official imports", async () => {
    // The results are still open, so the page was cached before the import.
    const athlete = spectator
      .getByRole("listitem")
      .filter({ hasText: FINISHERS[0].name });
    await spectator
      .getByRole("button", { name: FINISHERS[0].resultsTab })
      .click();
    await expect(athlete).toBeVisible();
    await expect(spectator.getByText(FINISHERS[0].swimTime)).toBeHidden();

    await openScreen(official, league, "League settings");
    await official.getByRole("link", { name: "Swim import" }).click();
    const fileChooser = official.waitForEvent("filechooser");
    await official.getByRole("button", { name: "Browse for file" }).click();
    await (
      await fileChooser
    ).setFiles({
      name: "swim-results.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(swimResults()),
    });
    await official
      .getByRole("button", { name: "Confirm and save 3 results" })
      .click();
    await expect(official.getByText("Saved 3 swim results.")).toBeVisible();

    await spectator.reload();
    for (const { name, resultsTab, swimTime } of FINISHERS) {
      await spectator.getByRole("button", { name: resultsTab }).click();
      await expect(
        spectator.getByRole("listitem").filter({ hasText: name }),
      ).toContainText(swimTime);
    }
  });
});

// The Call room tests use the seeded League, as its Caller. Athletes 90001 and
// 90002 are in run heat 1, and 90011 and 90012 in run heat 2. Athlete 90021 is
// in swim heat 3.
const SEEDED_LEAGUE = 1;
const UMAR = "#90021 Umar Fictional";

test.describe("Call room", () => {
  test.use({ storageState: signedInAs("caller") });

  // Before each test too, because a run that was stopped leaves its rows.
  test.beforeEach(clearCheckIns);
  test.afterAll(clearCheckIns);

  test("the camera ignores tags while a run heat question is open", async ({
    page,
  }) => {
    await standInForCamera(page);
    await openCallRoom(page, "1");
    const question = page.getByRole("alertdialog");

    await showTag(page, 90011);
    await expect(question).toContainText("#90011");

    // One of another heat would change the question, and one of this heat
    // would be checked in.
    await showTag(page, 90012);
    await showTag(page, 90001);
    await expect(question).toContainText("#90011");
    expect(checkIns("call_room_check_in")).toEqual([]);

    // Cancelled: the camera reads on, without a tap.
    await showTag(page, 90012);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toContainText("#90012");

    // Answered: the same.
    await showTag(page, null);
    await question.getByRole("button", { name: "Check in here" }).click();
    await expect(question).toBeHidden();
    await showTag(page, 90002);
    await expect
      .poll(() => checkIns("call_room_check_in"))
      .toEqual([
        [90002, 1],
        [90012, 1],
      ]);
  });

  test("a swim Undo that changed nothing says so", async ({ page }) => {
    await missOtherPhones(page);
    await openCallRoom(page, "swim/3");
    await enterAtCallRoom(page, 90021);
    const umar = swimRow(page);
    await expect(umar.getByLabel("Checked in")).toBeVisible();

    await undoneElsewhereBefore(page, "DELETE");
    await umar.getByRole("button", { name: "Undo" }).click();

    await expect(page.getByText(`${UMAR} was already undone.`)).toBeVisible();
    await expect(umar.getByLabel("Checked in")).toBeHidden();
    await enterAtCallRoom(page, 90021);
    await expect(umar.getByLabel("Checked in")).toBeVisible();
    expect(checkIns("swim_call_room_check_in")).toEqual([[90021, 3]]);
  });

  test("a swim move that changed nothing says so", async ({ page }) => {
    await missOtherPhones(page);
    await checkInAtSwimHeat4(page);
    await openCallRoom(page, "swim/3");
    await enterAtCallRoom(page, 90021);

    await undoneElsewhereBefore(page, "PATCH");
    await page.getByRole("button", { name: "Check in here" }).click();

    await expect(
      page.getByText(`${UMAR} is no longer checked in. Check them in again.`),
    ).toBeVisible();
    const umar = swimRow(page);
    await expect(umar.getByLabel("Checked in")).toBeHidden();
    expect(checkIns("swim_call_room_check_in")).toEqual([]);

    await enterAtCallRoom(page, 90021);
    await expect(umar.getByLabel("Checked in")).toBeVisible();
    expect(checkIns("swim_call_room_check_in")).toEqual([[90021, 3]]);
  });

  test("a swim move and Undo that do change something", async ({ page }) => {
    await missOtherPhones(page);
    await checkInAtSwimHeat4(page);
    await openCallRoom(page, "swim/3");
    const umar = swimRow(page);

    await enterAtCallRoom(page, 90021);
    await page.getByRole("button", { name: "Check in here" }).click();
    await expect(page.getByText(`Checked in: ${UMAR}`)).toBeVisible();
    await expect(umar.getByLabel("Checked in")).toBeVisible();
    expect(checkIns("swim_call_room_check_in")).toEqual([[90021, 3]]);

    await umar.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText(`Undone: ${UMAR}`)).toBeVisible();
    await expect(umar.getByLabel("Checked in")).toBeHidden();
    expect(checkIns("swim_call_room_check_in")).toEqual([]);
  });
});

type SignedIn = BrowserContextOptions["storageState"];

/** Another phone, signed in and with nothing stored on it. */
async function openPhone(browser: Browser, signedIn: SignedIn): Promise<Page> {
  const phone = await browser.newContext({ storageState: signedIn });
  return phone.newPage();
}

/** Goes to one of a League's race-day screens, by way of the Association. */
async function openScreen(page: Page, league: string, screen: string) {
  await page.goto("/associations");
  await page.getByRole("link", { name: league }).click();
  await page.getByRole("link", { name: screen, exact: true }).click();
}

/** Goes to one of a League's heat screens, for its only heat. */
async function openHeat(page: Page, league: string, screen: string) {
  await openScreen(page, league, screen);
  await page.getByRole("link", { name: "1", exact: true }).click();
}

/** Opens a Call room heat of the seeded League: "1", or "swim/3". */
async function openCallRoom(page: Page, heat: string) {
  const [{ association_id }] = query<{ association_id: number }>(
    `select association_id from league where id = ${SEEDED_LEAGUE}`,
  );
  await page.goto(
    `/associations/${association_id}/leagues/${SEEDED_LEAGUE}/call-room/${heat}`,
  );
}

/** Typed instead of scanned. */
async function enterAtCallRoom(page: Page, athleteNo: number) {
  await page.getByPlaceholder("Athlete number").fill(`${athleteNo}`);
  await page.getByRole("button", { name: "Check in", exact: true }).click();
}

/** Checks athlete 90021 in at swim heat 4, which isn't their own. */
async function checkInAtSwimHeat4(page: Page) {
  await openCallRoom(page, "swim/4");
  await enterAtCallRoom(page, 90021);
  await page.getByRole("button", { name: "Check in here" }).click();
  await expect(page.getByText(`Checked in: ${UMAR}`)).toBeVisible();
}

/** Athlete 90021 in the list of swim heat 3. A message can name them too. */
function swimRow(page: Page) {
  return page.getByRole("listitem").filter({ hasText: "Lane 5" });
}

/** Keeps the phone from hearing of changes made after it loaded the page. */
async function missOtherPhones(page: Page) {
  await page.routeWebSocket(/\/realtime\//, () => {});
}

/** Another phone undoes the swim check-in just before `method` arrives. */
async function undoneElsewhereBefore(page: Page, method: "DELETE" | "PATCH") {
  await page.route("**/rest/v1/swim_call_room_check_in*", async (route) => {
    if (route.request().method() === method) {
      runSql(
        `delete from swim_call_room_check_in where league_id = ${SEEDED_LEAGUE} and athlete_no = 90021`,
      );
    }
    await route.continue();
  });
}

/**
 * A camera that sees the tag `showTag` holds up to it. Must be called before
 * the page loads.
 */
async function standInForCamera(page: Page) {
  await page.addInitScript(() => {
    const camera = { tag: null as string | null, reads: 0 };
    Object.assign(window, { camera });
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      // A canvas only streams the frames drawn on it.
      const draw = () => {
        context?.fillRect(0, 0, canvas.width, canvas.height);
        requestAnimationFrame(draw);
      };
      draw();
      return canvas.captureStream();
    };
    Object.assign(window, {
      BarcodeDetector: class {
        async detect() {
          camera.reads += 1;
          return camera.tag === null ? [] : [{ rawValue: camera.tag }];
        }
      },
    });
  });
}

/**
 * Holds an athlete's Race tag up to the camera, or none. Returns after a few
 * reads of it, which gives the screen time to react.
 */
async function showTag(page: Page, athleteNo: number | null) {
  const before = await page.evaluate(
    (tag) => {
      const { camera } = window as unknown as {
        camera: { tag: string | null; reads: number };
      };
      camera.tag = tag;
      return camera.reads;
    },
    athleteNo === null ? null : `BCL-${athleteNo}`,
  );
  await page.waitForFunction(
    (reads) =>
      (window as unknown as { camera: { reads: number } }).camera.reads > reads,
    before + 2,
  );
}

/** The seeded League's check-ins: athlete number and heat. */
function checkIns(table: "call_room_check_in" | "swim_call_room_check_in") {
  const heat = table === "call_room_check_in" ? "run_heat" : "swim_heat";
  const rows = query<{ athlete_no: number; heat: number }>(
    `select athlete_no, ${heat} as heat from ${table} where league_id = ${SEEDED_LEAGUE} order by athlete_no`,
  );
  return rows.map((row) => [row.athlete_no, row.heat]);
}

/** Takes away the check-ins these tests make. */
function clearCheckIns() {
  for (const table of ["call_room_check_in", "swim_call_room_check_in"]) {
    runSql(
      `delete from ${table} where league_id = ${SEEDED_LEAGUE} and athlete_no in (90001, 90002, 90011, 90012, 90021)`,
    );
  }
}

/** The finishers in the order of their swim lanes. */
function byLane() {
  return FINISHERS.toSorted((a, b) => a.athleteNo - b.athleteNo);
}

function startListCsv(): string {
  const rows = byLane().map((a, index) => [
    a.ageCategory,
    a.name,
    a.athleteNo,
    1,
    1,
    index + 1,
  ]);
  return [
    "Age Category,Athlete name,Athlete No,Run Heat,Swim Heat,Swim Lane",
    ...rows.map((row) => row.join(",")),
  ].join("\n");
}

/** A Time Drops export of the start list's only swim heat. */
function swimResults(): string {
  const lanes = byLane().map(({ athleteNo, name, swimTime }, index) => {
    const swimmer = `${name} (${athleteNo})`.padEnd(30);
    return `   ${index + 1}      ${index + 1}  ${swimmer}  ${swimTime}`;
  });
  return [
    "Event #1   Heat 1    Race 1      Open 25 SC Meter Freestyle    (Start: 14:05:47)",
    " ",
    "LANE  PLACE  NAME                                TIME",
    " ",
    ...lanes,
    " ",
  ].join("\n");
}

/** Every page and piece of data `page` loads from now on, as text. */
function recordData(page: Page): Promise<string>[] {
  const loaded: Promise<string>[] = [];
  page.on("response", (response) => {
    const type = response.request().resourceType();
    if (["document", "fetch", "xhr"].includes(type)) {
      loaded.push(response.text());
    }
  });
  return loaded;
}
