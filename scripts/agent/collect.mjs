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
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";

import { holdsToken, readSession, wasCutShort } from "./rules.mjs";

const { OUT, BRANCH, EXECUTION_FILE, MINUTES, STARTED } = process.env;
const cutShort = wasCutShort(Number(MINUTES), Date.now() / 1000 - STARTED);
const git = (...args) =>
  execFileSync("git", args, { maxBuffer: 1024 ** 3 })
    .toString()
    .trim();

mkdirSync(OUT, { recursive: true });
const session = readSession(
  existsSync(EXECUTION_FILE)
    ? JSON.parse(readFileSync(EXECUTION_FILE, "utf8"))
    : [],
);

const finished = ["pr.md", "question.md", "failed.md"].some((f) =>
  existsSync(join(".agent", f)),
);
// Claude can be stopped in the middle of a commit.
rmSync(".git/index.lock", { force: true });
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
// Everything below becomes public with the artifact, so this is the last moment
// to notice that the agent wrote down the token it runs on.
const files = existsSync(".agent")
  ? readdirSync(".agent", { recursive: true })
      .map((name) => join(".agent", name))
      .filter((file) => lstatSync(file).isFile())
  : [];
const leaked =
  files.some((file) => holdsToken(readFileSync(file, "latin1"))) ||
  holdsToken(
    // Without -m, a merge commit shows no changes.
    git(
      "log",
      "-p",
      "-m",
      "--text",
      "agent-result",
      "--not",
      "--remotes=origin",
    ),
  );

if (commits > 0 && !leaked) {
  git(
    "bundle",
    "create",
    join(OUT, "work.bundle"),
    "agent-result",
    "--not",
    "--remotes=origin",
  );
}
if (!leaked) {
  for (const file of files) {
    cpSync(file, join(OUT, "agent", relative(".agent", file)));
  }
}

writeFileSync(
  join(OUT, "result.json"),
  JSON.stringify({
    session,
    cutShort,
    commits,
    leaked,
    leftUncommitted:
      finished && uncommitted ? uncommitted.split("\n").length : 0,
  }),
);
console.log(`${BRANCH}: ${commits} new commits, finished: ${finished}`);
