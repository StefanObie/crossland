import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, expect, it } from "vitest";

const collect = fileURLToPath(new URL("collect.mjs", import.meta.url));

let dir: string;
let repo: string;
let out: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "collect-"));
  repo = join(dir, "repo");
  out = join(dir, "out");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=Agent", "-c", "user.email=agent@example.com", ...args],
    { cwd: repo, stdio: "pipe" },
  );
const commit = (text: string) => {
  writeFileSync(join(repo, "file.txt"), text);
  git("add", "--all");
  git("commit", "-m", "change the file");
};

/** An agent's branch that merged a conflicting main, resolved as given. */
function mergeMain(resolution: string) {
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  commit("start\n");
  git("switch", "-q", "-c", "agent/issue-1");
  commit("the agent's line\n");
  git("switch", "-q", "main");
  commit("main's line\n");
  git("update-ref", "refs/remotes/origin/main", "main");
  git("switch", "-q", "agent/issue-1");
  expect(() => git("merge", "main")).toThrow();
  commit(resolution);
}

function result() {
  execFileSync(process.execPath, [collect], {
    cwd: repo,
    env: {
      ...process.env,
      OUT: out,
      BRANCH: "agent/issue-1",
      EXECUTION_FILE: join(dir, "none.json"),
      MINUTES: "90",
      STARTED: String(Date.now() / 1000),
    },
  });
  return {
    leaked: JSON.parse(readFileSync(join(out, "result.json"), "utf8")).leaked,
    handedOn: existsSync(join(out, "work.bundle")),
  };
}

it("hands on a merge of main", () => {
  mergeMain("both lines\n");
  expect(result()).toEqual({ leaked: false, handedOn: true });
});

it("hands nothing on when a merge commit holds a token", () => {
  mergeMain(`both lines ${"sk-ant"}-oat01-abcdef123\n`);
  expect(result()).toEqual({ leaked: true, handedOn: false });
});
