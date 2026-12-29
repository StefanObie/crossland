import { expect, test, type Page } from "@playwright/test";

import { leagueAddress, type LeagueNames } from "../lib/leagues/address";
import { leaguePath } from "./league-path";
import { query, runSql } from "./run-sql";
import { signedInAs } from "./signed-in";

// The seeded League, whose team the Placer is on.
const SEEDED_LEAGUE = 1;

// An Association the Placer isn't in. The database gives it an Organization
// of the same name. Its name starts like /auth, which anyone may open.
const ASSOCIATION = "Authentic Pretend";
const LEAGUE = "Address Check";
const theirs: LeagueNames = {
  association: "authentic-pretend",
  organization: "authentic-pretend",
  league: "address-check-2027-03-06",
};
const madeUp: LeagueNames = { ...theirs, association: "authentic-nowhere" };

/** The same pages for each: from the Association down to a download. */
function pagesOf(names: LeagueNames): string[] {
  return [
    `/${names.association}`,
    `/${names.association}/org/${names.organization}`,
    leagueAddress(names),
    leagueAddress(names, "timer", 1),
    leagueAddress(names, "export-xlsx"),
  ];
}

// Before too, because a run that was stopped leaves its rows.
test.beforeAll(() => {
  removeRows();
  runSql(
    `insert into association (name, sport) values ('${ASSOCIATION}', 'biathlon')`,
  );
  // One in that Association, and one next to the seeded League.
  runSql(
    `insert into league (name, league_date, season, association_id)
     select '${LEAGUE}', '2027-03-06', 2027, id from association
     where name = '${ASSOCIATION}'
       or id = (select association_id from league where id = ${SEEDED_LEAGUE})`,
  );
  // The Default team was copied onto it, and nobody may have a Role.
  runSql(
    `delete from league_team_member
     where league_id in (select id from league where name = '${LEAGUE}')`,
  );
});
test.afterAll(removeRows);

test("someone signed out can't tell which addresses exist", async ({
  page,
}) => {
  for (const address of [...pagesOf(theirs), ...pagesOf(madeUp)]) {
    await page.goto(address);
    await expect(page, address).toHaveURL("/auth/login");
  }
});

test.describe("A Placer", () => {
  test.use({ storageState: signedInAs("placer") });

  test("can't tell another Association from one that doesn't exist", async ({
    page,
  }) => {
    const nowhere = pagesOf(madeUp);
    for (const [index, address] of pagesOf(theirs).entries()) {
      const exists = await open(page, address);
      expect(exists, address).toEqual(await open(page, nowhere[index]));
      if (!address.endsWith("/xlsx")) {
        expect(exists.text, address).toContain("could not be found");
      }
    }
  });

  test("finds a League only under its own Association", async ({ page }) => {
    const address = leaguePath(SEEDED_LEAGUE);
    await page.goto(address);
    await expect(page.getByRole("link", { name: "Position" })).toBeVisible();

    const [, association, ...rest] = address.split("/");
    expect(association).not.toBe(theirs.association);
    await page.goto(["", theirs.association, ...rest].join("/"));
    await expect(page.getByText("could not be found")).toBeVisible();
  });

  test("gets No access only at the address of a League they have no Role on", async ({
    page,
  }) => {
    const [{ id }] = query<{ id: number }>(
      `select id from league where name = '${LEAGUE}'
       and association_id = (select association_id from league where id = ${SEEDED_LEAGUE})`,
    );
    const address = leaguePath(id);
    const noAccess = page.getByText("No access", { exact: true });
    await page.goto(address);
    await expect(noAccess).toBeVisible();

    // Mistyped, with the same date.
    await page.goto(address.replace("address-check", "adress-check"));
    await expect(page.getByText("could not be found")).toBeVisible();

    // A League's address keeps the date it was created with.
    runSql(`update league set league_date = '2027-04-10' where id = ${id}`);
    expect(leaguePath(id)).toBe(address);
    await page.goto(address);
    await expect(noAccess).toBeVisible();
  });
});

/** What someone gets at an address, once the page has finished loading. */
async function open(page: Page, address: string) {
  const answer = await page.goto(address, { waitUntil: "networkidle" });
  return {
    status: answer?.status(),
    text: await page.locator("body").innerText(),
  };
}

function removeRows() {
  const leagues = `select id from league where name = '${LEAGUE}'`;
  const associations = `select id from association where name = '${ASSOCIATION}'`;
  for (const rows of [
    `audit_log where league_id in (${leagues}) or association_id in (${associations})`,
    `league_team_member where league_id in (${leagues})`,
    `league where name = '${LEAGUE}'`,
    `association where name = '${ASSOCIATION}'`,
  ]) {
    runSql(`delete from ${rows}`);
  }
}
