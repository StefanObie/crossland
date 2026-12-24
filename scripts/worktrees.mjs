// Git's list of this repo's checkouts: the main one and its worktrees.

import { execFileSync } from "node:child_process";

/** Runs git in a folder. An error holds what git said in `stderr`. */
export const git = (folder, ...args) =>
  execFileSync("git", ["-C", folder, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/**
 * Every checkout, the main one first. `branch` is null when the checkout isn't
 * on a branch, as in the middle of a rebase.
 */
export const checkouts = (folder) =>
  git(folder, "worktree", "list", "--porcelain", "-z")
    .split("\0\0")
    .filter(Boolean)
    .map((entry) => {
      const lines = entry.split("\0");
      const value = (key) =>
        lines.find((l) => l.startsWith(`${key} `))?.slice(key.length + 1);
      return {
        path: value("worktree"),
        branch: value("branch")?.replace("refs/heads/", "") ?? null,
      };
    });

/** The main checkout, from any folder in it or in one of its worktrees. */
export const mainCheckout = (folder) => checkouts(folder)[0].path;
