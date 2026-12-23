// Calls to GitHub through the `gh` that Actions runners have installed. It
// signs in with GH_TOKEN.

import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

export const REPO = process.env.GITHUB_REPOSITORY;
export const OWNER = process.env.GITHUB_REPOSITORY_OWNER;
export const BOT = process.env.AGENT_BOT_NAME;

const run = (command, args, input) =>
  execFileSync(command, args, {
    input,
    maxBuffer: 1024 ** 3,
    stdio: ["pipe", "pipe", "inherit"],
  }).toString();

export const git = (...args) => run("git", args).trim();
export const gitWithInput = (input, ...args) => run("git", args, input).trim();
export const ghText = (...args) => run("gh", args);

/** One REST call on this repo. */
export function api(path, { method = "GET", body } = {}) {
  const args = ["api", `repos/${REPO}/${path}`, "--method", method];
  if (body) args.push("--input", "-");
  const out = run("gh", args, body && JSON.stringify(body));
  return out ? JSON.parse(out) : null;
}

/** Every page of a list. `key` is for lists that GitHub wraps in an object. */
export const all = (path, key = "") =>
  run("gh", [
    "api",
    `repos/${REPO}/${path}`,
    "--paginate",
    "--jq",
    `.${key}[] | tojson`,
  ])
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));

export const comment = (number, body) =>
  api(`issues/${number}/comments`, { method: "POST", body: { body } });

/** Adds and removes labels in one write. */
export function relabel(number, add, remove) {
  const now = api(`issues/${number}`).labels.map((l) => l.name);
  const labels = [
    ...new Set([...now.filter((l) => !remove.includes(l)), ...add]),
  ];
  api(`issues/${number}`, { method: "PATCH", body: { labels } });
}

export function setOutputs(outputs) {
  for (const [name, value] of Object.entries(outputs)) {
    const end = `end-${randomUUID()}`;
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `${name}<<${end}\n${value}\n${end}\n`,
    );
  }
}
