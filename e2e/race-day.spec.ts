import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";

import { leagueToday } from "../lib/leagues/today";

// Invented athletes, in the order they finish. The start list has them in
// another order, so a time that lands on the wrong athlete is noticed.
const FINISHERS = [
  {
    athleteNo: 90102,
    name: "Bruno Pretend",
    ageCategory: "U/15 BOYS",
    resultsTab: "Boys/Men",
  },
  {
    athleteNo: 90103,
    name: "Cora Madeup",
    ageCategory: "MASTERS 70+ WOMEN",
    resultsTab: "Girls/Ladies",
  },
  {
    athleteNo: 90101,
    name: "Ada Fictional",
    ageCategory: "U/15 GIRLS",
    resultsTab: "Girls/Ladies",
  },
];

// Invented swim times, by Athlete number, in the swim lane order of the start
// list.
const SWIMS = [
  { athleteNo: 90101, time: "00:31.20" },
  { athleteNo: 90102, time: "00:28.45" },
  { athleteNo: 90103, time: "00:44.10" },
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
    await expect(spectator.getByText(SWIMS[1].time)).toBeHidden();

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
    for (const { athleteNo, name, resultsTab } of FINISHERS) {
      const swim = SWIMS.find((s) => s.athleteNo === athleteNo)!;
      await spectator.getByRole("button", { name: resultsTab }).click();
      await expect(
        spectator.getByRole("listitem").filter({ hasText: name }),
      ).toContainText(swim.time);
    }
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

function startListCsv(): string {
  const rows = FINISHERS.toSorted((a, b) => a.athleteNo - b.athleteNo).map(
    (a, index) => [a.ageCategory, a.name, a.athleteNo, 1, 1, index + 1],
  );
  return [
    "Age Category,Athlete name,Athlete No,Run Heat,Swim Heat,Swim Lane",
    ...rows.map((row) => row.join(",")),
  ].join("\n");
}

/** A Time Drops export of the start list's only swim heat. */
function swimResults(): string {
  const lanes = SWIMS.map(({ athleteNo, time }, index) => {
    const { name } = FINISHERS.find((a) => a.athleteNo === athleteNo)!;
    const swimmer = `${name} (${athleteNo})`.padEnd(30);
    return `   ${index + 1}      ${index + 1}  ${swimmer}  ${time}`;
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
