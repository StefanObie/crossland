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
    results: "Boys/Men",
  },
  {
    athleteNo: 90103,
    name: "Cora Madeup",
    ageCategory: "MASTERS 70+ WOMEN",
    results: "Girls/Ladies",
  },
  {
    athleteNo: 90101,
    name: "Ada Fictional",
    ageCategory: "U/15 GIRLS",
    results: "Girls/Ladies",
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
    await openScreen(timer, league, "Timer");
    await timer.getByRole("link", { name: "1", exact: true }).click();
    await timer.getByRole("button", { name: "Start heat" }).click();

    const recorded: string[] = [];
    for (const seq of FINISHERS.keys()) {
      await timer.getByRole("button", { name: "Record finish" }).click();
      const capture = timer
        .getByRole("listitem")
        .filter({ hasText: `#${seq + 1} ` });
      await expect(capture).toBeVisible();
      const time = /\d{2}:\d{2}\.\d{2}/.exec(await capture.innerText());
      recorded.push(time?.[0] ?? "no time");
    }
    await expect(timer.getByText("Finished 3 / 3")).toBeVisible();
    return recorded;
  });

  await test.step("The Position screen records who finished", async () => {
    const position = await openPhone(browser, signedIn);
    await openScreen(position, league, "Position");
    await position.getByRole("link", { name: "1", exact: true }).click();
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
    await openScreen(official, league, "Reconcile");
    await official.getByRole("link", { name: "1", exact: true }).click();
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

    const link = official.getByRole("link", { name: "View public results" });
    resultsAddress = (await link.getAttribute("href")) ?? "";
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
    for (const [index, { name, results }] of FINISHERS.entries()) {
      await spectator.getByRole("button", { name: results }).click();
      await expect(
        spectator.getByRole("listitem").filter({ hasText: name }),
      ).toContainText(times[index]);
      shown.push(await spectator.locator("body").innerText());
    }

    const data = (await Promise.all(loaded)).join("\n");
    for (const { name } of FINISHERS) expect(data).toContain(name);

    // Points can hold the same digits, but always with decimals.
    const birthYear = Number(today.slice(0, 4)) - AGED.age;
    const leak = new RegExp(`birth|(?<![\\d.])${birthYear}(?![\\d.])`, "i");
    expect(shown.join("\n")).not.toMatch(leak);
    expect(data).not.toMatch(leak);
  });
});

type SignedIn = BrowserContextOptions["storageState"];

/** Opens the app on another phone, signed in and with nothing stored on it. */
async function openPhone(browser: Browser, signedIn: SignedIn): Promise<Page> {
  const phone = await browser.newContext({ storageState: signedIn });
  const page = await phone.newPage();
  await page.goto("/associations");
  return page;
}

/** Goes to one of a League's race-day screens, by way of the Association. */
async function openScreen(page: Page, league: string, screen: string) {
  await page.goto("/associations");
  await page.getByRole("link", { name: league }).click();
  await page.getByRole("link", { name: screen, exact: true }).click();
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
