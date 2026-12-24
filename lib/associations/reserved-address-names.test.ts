import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/**
 * The first parts of addresses that the app's own pages use. A route group,
 * like `(public)`, isn't part of the address, so its folders count instead.
 * Dynamic, private and parallel route folders take no fixed name.
 */
function topLevelPages(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !/^[[_@]/.test(entry.name))
    .flatMap(({ name }) =>
      name.startsWith("(") ? topLevelPages(join(folder, name)) : [name],
    );
}

/** The list the database uses, read from its schema: there is no copy of it. */
function reservedAddressNames(): string[] {
  const schema = readFileSync("supabase/schemas/01_associations.sql", "utf8");
  const body = schema.match(
    /function private\.reserved_address_names\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/,
  )?.[1];
  return [...(body ?? "").matchAll(/'([^']+)'/g)].map(([, name]) => name);
}

// Otherwise an Association could get an address that opens the app's page
// (ADR 0004).
it("keeps the name of every top-level page from Associations", () => {
  const pages = topLevelPages("app");
  expect(pages).toContain("results");
  expect(reservedAddressNames()).toEqual(expect.arrayContaining(pages));
});
