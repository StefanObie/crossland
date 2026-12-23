#!/usr/bin/env node
// Blocks real personal data from this public repo. It can only see what has a
// recognisable shape: a real name typed into a test looks like any other name,
// so AGENTS.md carries the rule for those.
//
// It never prints what it found, because CI logs are public too.
//
// Usage:
//   node scripts/check-personal-data.mjs             every tracked file
//   node scripts/check-personal-data.mjs --pre-push  every commit being pushed
//                                                    (reads git's pre-push stdin)

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DATA_FILE =
  /\.(pdf|csv|tsv|txt|xlsx?|xlsm|ods|docx?|zip|gz|dump|bak|sqlite3?|db)$/i;
/** Data files checked by hand and known to be invented. */
const APPROVED_FILES = new Set(["lib/swim/__fixtures__/session-results.txt"]);

const FIXTURE = /(^|\/)__fixtures__\//;
/** A result row, "lane place name (number", as Time Drops prints it. */
const RESULT_ROW = /^\s*\d+\s+\d+\s.*?\((\d+)(\)?)/;
/** Invented athletes are numbered from here up. */
const FIRST_INVENTED_NUMBER = 90000;

const EMAIL = /[\w.%+-]+@((?:[a-z0-9-]+\.)+[a-z]{2,})\b/gi;
const TEST_DOMAIN = /(^|\.)(example\.(com|org|net)|test|example|invalid)$/i;
const APPROVED_EMAILS = new Set([
  "admin@email.com", // a commented-out default in supabase/config.toml
  "agent_bot_name@users.noreply.github.com", // filled in by agent.yml
  "invites@crossland.co.za",
  "swim-reader@biathlon-swim-importer.iam.gserviceaccount.com",
]);

const PHONE =
  /(?<![\w.+-])(\+27[ -]?\d{2}|0[1-8]\d)[ -]?\d{3}[ -]?\d{4}(?![\w-]|\.\d)/;
const THIRTEEN_DIGITS = /(?<![\w.])\d{13}(?![\w.])/g;

/** A South African ID number: a date of birth first and a Luhn digit last. */
function isIdNumber(digits) {
  const month = Number(digits.slice(2, 4));
  const day = Number(digits.slice(4, 6));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const sum = [...digits].reverse().reduce((total, digit, i) => {
    const n = Number(digit) * (i % 2 ? 2 : 1);
    return total + (n > 9 ? n - 9 : n);
  }, 0);
  return sum % 10 === 0;
}

/** @returns {{ line: number | null, problem: string }[]} */
export function findPersonalData(path, content) {
  const found = [];
  if (DATA_FILE.test(path) && !APPROVED_FILES.has(path)) {
    found.push({
      line: null,
      problem: "data file that is not on the approved list",
    });
  }
  // Binary files and lockfile hashes hold nothing these patterns can read.
  if (content.includes("\0") || /(^|\/)package-lock\.json$/.test(path)) {
    return found;
  }

  content.split("\n").forEach((text, i) => {
    const add = (problem) => found.push({ line: i + 1, problem });

    const row = FIXTURE.test(path) && RESULT_ROW.exec(text);
    if (row) {
      const [, number, closed] = row;
      // The name column can cut a number short: "(90" stands for 90xxx.
      const invented = closed
        ? Number(number) >= FIRST_INVENTED_NUMBER
        : number.startsWith("9");
      if (!invented) add(`athlete number below ${FIRST_INVENTED_NUMBER}`);
    }

    for (const [email, domain] of text.matchAll(EMAIL)) {
      if (
        !TEST_DOMAIN.test(domain) &&
        !APPROVED_EMAILS.has(email.toLowerCase())
      ) {
        add("email address outside the test domains");
      }
    }
    if (PHONE.test(text)) add("phone number");
    if ((text.match(THIRTEEN_DIGITS) ?? []).some(isIdNumber)) add("ID number");
  });
  return found;
}

const git = (args, input) =>
  execFileSync("git", args, { input, maxBuffer: 1024 ** 3 });
const list = (args) => git(args).toString().split("\0").filter(Boolean);

/** Every tracked file, as staged: [{ path, blob }]. */
function trackedFiles() {
  return list(["ls-files", "-s", "-z"]).map((entry) => {
    const [meta, path] = entry.split("\t");
    return { path, blob: meta.split(" ")[1] };
  });
}

/**
 * Every file version added by the commits being pushed. All of them, not only
 * the last: a file removed again by a later commit is still published.
 */
function pushedFiles(stdin) {
  const tips = stdin
    .split("\n")
    .map((line) => line.split(" ")[1])
    .filter((sha) => sha && !/^0+$/.test(sha));
  if (tips.length === 0) return [];
  const commits = git(["rev-list", ...tips, "--not", "--remotes"])
    .toString()
    .split("\n")
    .filter(Boolean);
  const files = new Map();
  for (const commit of commits) {
    // -m compares a merge with each parent, so its own edits are seen too.
    const raw = list(
      "diff-tree -r -m --root --no-commit-id --no-renames --diff-filter=d -z"
        .split(" ")
        .concat(commit),
    );
    for (let i = 0; i < raw.length; i += 2) {
      const blob = raw[i].split(" ")[3];
      files.set(`${blob} ${raw[i + 1]}`, { path: raw[i + 1], blob });
    }
  }
  return [...files.values()];
}

/** Reads all blobs with one git process, so the whole repo takes under a second. */
function* contents(files) {
  const out = git(
    ["cat-file", "--batch"],
    files.map((f) => `${f.blob}\n`).join(""),
  );
  let at = 0;
  for (const { path } of files) {
    const end = out.indexOf("\n", at);
    const [, type, size] = out.toString("utf8", at, end).split(" ");
    if (type === "missing") {
      at = end + 1; // a submodule's commit
      continue;
    }
    yield { path, content: out.toString("utf8", end + 1, end + 1 + +size) };
    at = end + 1 + +size + 1;
  }
}

function main() {
  const files = process.argv.includes("--pre-push")
    ? pushedFiles(readFileSync(0, "utf8"))
    : trackedFiles();
  if (files.length === 0) return;

  const problems = [];
  for (const { path, content } of contents(files)) {
    for (const { line, problem } of findPersonalData(path, content)) {
      problems.push(`  ${path}${line ? `:${line}` : ""}  ${problem}`);
    }
  }
  if (problems.length === 0) return;

  console.error(`Possible personal data:\n${problems.join("\n")}\n`);
  console.error(
    "This repo is public. Use invented data (see AGENTS.md). If the data is\n" +
      "invented or already public, add it to the approved lists in\n" +
      "scripts/check-personal-data.mjs. If it is in an earlier commit you have not\n" +
      "pushed, rewrite that commit: removing it in a later one still publishes it.",
  );
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
