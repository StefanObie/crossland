import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = resolve("scripts/check-grants.mjs");

const policy =
  'create policy "Members can read" on thing for select to authenticated using (true);';
const grant = "grant select on thing to authenticated;";

describe("check-grants", () => {
  let repo: string;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "check-grants-"));
    mkdirSync(join(repo, "supabase/schemas"), { recursive: true });
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  const write = (name: string, sql: string) =>
    writeFileSync(join(repo, "supabase/schemas", name), sql);
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: repo,
      encoding: "utf8",
    });

  // CI names no files; the run before a commit names only the changed ones.
  describe.each([
    ["without file names", []],
    ["with the first file's name", ["supabase/schemas/01_first.sql"]],
    ["with the last file's name", ["supabase/schemas/02_last.sql"]],
  ])("%s", (_, args) => {
    it("accepts a policy whose grant is in another file", () => {
      write("01_first.sql", grant);
      write("02_last.sql", policy);
      expect(run(...args)).toMatchObject({ status: 0, stderr: "" });
    });

    it.each(["01_first.sql", "02_last.sql"])(
      "refuses a policy without its grant in %s",
      (file) => {
        write("01_first.sql", "");
        write("02_last.sql", "");
        write(file, policy);
        const { status, stderr } = run(...args);
        expect(status).toBe(1);
        expect(stderr).toContain("grant select on thing to authenticated;");
      },
    );
  });
});
