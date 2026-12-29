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
// What the Associations were called before, theirs and the seeded one.
const theirOldName = "authentic-before";
const ourOldName = "authentic-seeded-before";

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
  runSql(
    `insert into old_address (association_id, address_name)
     select id, '${theirOldName}' from association where name = '${ASSOCIATION}'
     union all
     select association_id, '${ourOldName}' from league where id = ${SEEDED_LEAGUE}`,
  );
  runSql(
    `insert into association_admin (association_id, user_id)
     select a.id, u.id from association a, auth.users u
     where a.name = '${ASSOCIATION}' and u.email = 'admin@example.com'`,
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
    const theirOld = { ...theirs, association: theirOldName };
    for (const names of [theirs, theirOld]) {
      for (const [index, address] of pagesOf(names).entries()) {
        const exists = await open(page, address);
        await expect(page).toHaveURL(address);
        expect(exists, address).toEqual(await open(page, nowhere[index]));
        if (!address.endsWith("/xlsx")) {
          expect(exists.text, address).toContain("could not be found");
        }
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
    // The Admin below changes this League's address, which ends in its date.
    runSql(`update league set league_date = '2027-03-06' where id = ${id}`);

    // An old address of it says no more than one it never had.
    runSql(
      `insert into old_address (association_id, organization_id, league_id, address_name)
       select association_id, organization_id, id, 'once-2027-03-06' from league where id = ${id}`,
    );
    const once = address.replace(/[^/]+$/, "once-2027-03-06");
    const never = address.replace(/[^/]+$/, "never-2027-03-06");
    const old = await open(page, once);
    await expect(page).toHaveURL(once);
    expect(old).toEqual(await open(page, never));
  });
});

test.describe("An Association Admin", () => {
  test.use({ storageState: signedInAs("admin") });

  test("changes a League's address, and both old ones forward", async ({
    page,
  }) => {
    const [{ id }] = query<{ id: number }>(
      `select id from league where name = '${LEAGUE}'
       and association_id = (select association_id from league where id = ${SEEDED_LEAGUE})`,
    );
    const first = leaguePath(id);
    const second = first.replace(/[^/]+$/, "second-name-2027-03-06");
    const newest = first.replace(/[^/]+$/, "third-name-2027-03-06");

    await page.goto(`${first}/settings/results`);
    // The page at the old address stays in the document, hidden.
    const form = page.locator("form:visible", { hasText: "League address" });
    const field = form.getByLabel("League address");
    const save = form.getByRole("button", { name: "Save" });

    await field.fill("Second: NAME!");
    await expect(form).toContainText(`New address: ${second}`);
    await save.click();
    await expect(page).toHaveURL(`${second}/settings/results`);
    await expect(form).toContainText(`Address now: ${second}`);

    await field.fill("third name");
    await save.click();
    await expect(page).toHaveURL(`${newest}/settings/results`);

    for (const old of [first, second]) {
      await page.goto(`${old}/timer`);
      await expect(page).toHaveURL(`${newest}/timer`);
      await expect(page.getByText("No run heats found")).toBeVisible();
    }

    // Straight to the newest, for a download and below an old Association too.
    const [, , ...below] = first.split("/");
    for (const old of [first, ["", ourOldName, ...below].join("/")]) {
      const answer = await page.request.get(`${old}/settings/export/xlsx`, {
        maxRedirects: 0,
      });
      expect(answer.status()).toBe(307);
      expect(answer.headers()["location"]).toBe(
        `${newest}/settings/export/xlsx`,
      );
    }
  });

  test("changes an Organization's and an Association's address, and back", async ({
    page,
  }) => {
    const { association, organization } = theirs;
    const original = `/${association}/org/${organization}?tab=address`;
    for (const [label, renamed] of [
      ["Organization address", `/${association}/org/renamed?tab=address`],
      ["Association address", `/renamed/org/${organization}?tab=address`],
    ]) {
      const form = page.locator("form:visible", { hasText: label });
      const field = form.getByLabel(label);
      const save = form.getByRole("button", { name: "Save" });
      await page.goto(original);
      const before = await field.inputValue();

      await field.fill("Renamed");
      await save.click();
      await expect(page).toHaveURL(renamed);
      await expect(field).toHaveValue("renamed");

      await field.fill(before);
      await save.click();
      await expect(page).toHaveURL(original);
      await expect(field).toHaveValue(before);
      await expect(save).toBeDisabled();

      await page.goto(renamed);
      await expect(page).toHaveURL(original);
    }
  });

  test("keeps the tab when an old address forwards", async ({ page }) => {
    const [, association, org, organization] =
      leaguePath(SEEDED_LEAGUE).split("/");
    await page.goto(`/${ourOldName}/${org}/${organization}?tab=address`);
    await expect(page).toHaveURL(
      `/${association}/${org}/${organization}?tab=address`,
    );
    await expect(page.getByLabel("Association address")).toHaveValue(
      association,
    );

    await page.goto(`/${ourOldName}`);
    await expect(page).toHaveURL(`/${association}/${org}/${organization}`);
  });

  test("is told that an address is reserved, and nothing changes", async ({
    page,
  }) => {
    const [, association, org, organization] =
      leaguePath(SEEDED_LEAGUE).split("/");
    const tab = `/${association}/${org}/${organization}?tab=address`;
    await page.goto(tab);
    const form = page.locator("form", { hasText: "Association address" });
    await form.getByLabel("Association address").fill("Results");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toContainText("The app keeps that address");
    await page.goto(tab);
    await expect(form).toContainText(`Address now: /${association}`);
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
    `old_address where address_name in ('${theirOldName}', '${ourOldName}')`,
    `audit_log where league_id in (${leagues}) or association_id in (${associations})`,
    `league_team_member where league_id in (${leagues})`,
    `league where name = '${LEAGUE}'`,
    `association where name = '${ASSOCIATION}'`,
  ]) {
    runSql(`delete from ${rows}`);
  }
}
