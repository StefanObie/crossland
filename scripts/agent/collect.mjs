#!/usr/bin/env node
// Runs in the agent's job, after the agent. Gathers in OUT what the publish job
// needs. Artifacts of a public repo are public, so nothing from the session
// itself goes in, apart from the numbers in result.json.
//
// It is copied out of main before the agent starts, so it imports nothing but
// rules.mjs beside it.

import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { readSession } from "./rules.mjs";

const { OUT, BRANCH, EXECUTION_FILE } = process.env;
const git = (...args) => execFileSync("git", args).toString().trim();

mkdirSync(OUT, { recursive: true });
const session = readSession(
  existsSync(EXECUTION_FILE)
    ? JSON.parse(readFileSync(EXECUTION_FILE, "utf8"))
    : [],
);

const finished = ["pr.md", "question.md", "failed.md"].some((f) =>
  existsSync(join(".agent", f)),
);
const uncommitted = git("status", "--porcelain");
if (uncommitted && !finished) {
  // Stopped half-way: keep what it had, hooks or not.
  git("add", "--all");
  git(
    "commit",
    "--no-verify",
    "-m",
    "chore: keep unfinished work from a stopped run",
  );
}

// The agent may have switched branches; its work is wherever it ended up.
git("branch", "--force", "agent-result", "HEAD");
const commits = Number(
  git("rev-list", "--count", "agent-result", "--not", "--remotes=origin"),
);
if (commits > 0) {
  git(
    "bundle",
    "create",
    join(OUT, "work.bundle"),
    "agent-result",
    "--not",
    "--remotes=origin",
  );
}
if (existsSync(".agent"))
  cpSync(".agent", join(OUT, "agent"), { recursive: true });

writeFileSync(
  join(OUT, "result.json"),
  JSON.stringify({
    session,
    commits,
    leftUncommitted:
      finished && uncommitted ? uncommitted.split("\n").length : 0,
  }),
);
console.log(`${BRANCH}: ${commits} new commits, finished: ${finished}`);
