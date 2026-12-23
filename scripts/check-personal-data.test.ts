import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { findPersonalData } from "./check-personal-data.mjs";

// Values that must be caught are put together here, so that this file doesn't
// trip the check itself.
const at = (user: string, domain: string) => `${user}@${domain}`;
const phone = ["082", "000", "0000"];
const idNumber = "900101" + "0000" + "080";

const problems = (path: string, content: string) =>
  findPersonalData(path, content).map((f) => f.problem);

describe("findPersonalData", () => {
  it.each(["entries.pdf", "docs/Entries.XLSX", "a/b.csv", "results.txt"])(
    "blocks the data file %s",
    (path) => {
      expect(problems(path, "")).toEqual([
        "data file that is not on the approved list",
      ]);
    },
  );

  it("allows the approved swim fixture", () => {
    expect(problems("lib/swim/__fixtures__/session-results.txt", "")).toEqual(
      [],
    );
  });

  describe("athlete numbers in fixtures", () => {
    const row = (name: string) =>
      problems("lib/x/__fixtures__/a.ts", `   1      2  ${name}   36.60`);

    it("allows invented numbers, whole or cut short", () => {
      expect(row("Ada Fictional (AFL) (90101)")).toEqual([]);
      expect(row("Ada van der Fictional (AFL) (90")).toEqual([]);
      expect(row("Ada Fictional")).toEqual([]);
    });

    it("blocks numbers a real athlete could have, whole or cut short", () => {
      expect(row("Ada Fictional (1234)")).toHaveLength(1);
      expect(row("Ada Fictional (9012)")).toHaveLength(1);
      expect(row("Ada van der Fictional (AFL) (81")).toHaveLength(1);
    });
  });

  it("blocks email addresses outside the test domains", () => {
    expect(problems("a.ts", at("ada", "gmail.com"))).toHaveLength(1);
    expect(problems("a.ts", at("ada", "notexample.com"))).toHaveLength(1);
    expect(problems("a.ts", at("ada", "example.com"))).toEqual([]);
    expect(problems("a.sql", at("official", "age.test"))).toEqual([]);
  });

  it("blocks phone numbers, however they are spaced", () => {
    expect(problems("a.md", phone.join(""))).toHaveLength(1);
    expect(problems("a.md", phone.join(" "))).toHaveLength(1);
    expect(
      problems("a.md", ["+27", "82", ...phone.slice(1)].join(" ")),
    ).toHaveLength(1);
  });

  it("blocks ID numbers but not other 13-digit numbers", () => {
    const lastDigits = Array.from({ length: 10 }, (_, d) => `${d}`).filter(
      (d) => problems("a.md", idNumber.slice(0, 12) + d).length > 0,
    );
    expect(lastDigits).toHaveLength(1);
    expect(problems("a.md", "17" + "99999999999")).toEqual([]);
  });

  it("gives the line but not the value, because CI logs are public", () => {
    const found = findPersonalData("a.md", `ok\n${at("ada", "gmail.com")}`);
    expect(found[0].line).toBe(2);
    expect(JSON.stringify(found)).not.toContain("ada");
  });
});

describe("--pre-push", () => {
  let repo: string;
  // Git sets these inside a hook, and they would point at this repo.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  ) as NodeJS.ProcessEnv;
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      { cwd: repo, env, encoding: "utf8" },
    ).trim();
  const commit = (file: string, content: string) => {
    writeFileSync(join(repo, file), content);
    git("add", "-A");
    git("commit", "-qm", file);
  };
  const push = () =>
    spawnSync(
      process.execPath,
      [join(__dirname, "check-personal-data.mjs"), "--pre-push"],
      {
        cwd: repo,
        env,
        encoding: "utf8",
        input: `refs/heads/x ${git("rev-parse", "HEAD")} refs/heads/x ${"0".repeat(40)}\n`,
      },
    );

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "personal-data-"));
    git("init", "-q");
    commit("a.md", "nothing personal");
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it("passes a clean push", () => {
    expect(push().status).toBe(0);
  });

  it("blocks data that a later commit removed again", () => {
    commit("b.md", at("ada", "gmail.com"));
    commit("b.md", "removed");
    const { status, stderr } = push();
    expect(status).toBe(1);
    expect(stderr).toContain("b.md:1");
  });

  it("skips commits that are already on the remote", () => {
    commit("b.md", at("ada", "gmail.com"));
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    commit("c.md", "clean");
    expect(push().status).toBe(0);
  });
});
