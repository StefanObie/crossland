#!/usr/bin/env node
// Tidies up after a merge: updates the main checkout, applies new migrations to
// the local database that all worktrees share, and removes finished worktrees
// with their branches. It never uses force, and says what it kept and why.
//
// Usage: npm run tidy

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

import { checkouts, git } from "./worktrees.mjs";

/**
 * Why a worktree is kept. An empty list means that it is finished.
 * `mergedCommits` holds the last commit of each merged PR from its branch.
 *
 * @param {{
 *   branch: string | null,
 *   lastCommit: string,
 *   mergedCommits: string[],
 *   changedFiles: number,
 *   programs: string[],
 *   startedHere: boolean,
 *   holdsWorktree: boolean,
 * }} worktree
 */
export function whyKept(worktree) {
  const { branch, lastCommit, mergedCommits, changedFiles, programs } =
    worktree;
  const reasons = [];
  if (!branch) reasons.push("it isn't on a branch");
  else if (mergedCommits.length === 0) {
    reasons.push(`${branch} has no merged PR`);
  } else if (!mergedCommits.includes(lastCommit)) {
    reasons.push(`the last commit of ${branch} isn't the one that was merged`);
  }
  if (changedFiles > 0) {
    const files = changedFiles === 1 ? "file" : "files";
    reasons.push(`${changedFiles} changed or untracked ${files}`);
  }
  // The command itself runs there too, which says nothing new.
  if (worktree.startedHere) reasons.push("tidy was started from it");
  else if (programs.length) reasons.push(`in use by ${programs.join(", ")}`);
  // Git ignores that folder, so it would be deleted without a warning.
  if (worktree.holdsWorktree) reasons.push("another worktree is inside it");
  return reasons;
}

const isInside = (path, folder) =>
  path === folder || path.startsWith(folder + sep);

/**
 * The programs with their working directory in a folder, as "node (1234)".
 * Linux hides this for other users' programs, so those are missed.
 */
function programsIn(folder) {
  const found = [];
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      if (isInside(readlinkSync(`/proc/${pid}/cwd`), folder)) {
        const name = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
        found.push(`${name} (${pid})`);
      }
    } catch {
      // It has ended, or it belongs to another user.
    }
  }
  return found;
}

const changedFilesIn = (folder) =>
  git(folder, "status", "--porcelain", "--untracked-files=normal")
    .split("\n")
    .filter(Boolean).length;

/** Fast-forwards the main checkout, or throws why it can't. */
function updateMain({ path, branch }) {
  if (branch !== "main") {
    throw new Error(`it is on ${branch ?? "no branch"}, not on main`);
  }
  if (changedFilesIn(path) > 0) throw new Error("it has uncommitted changes");
  if (git(path, "rev-list", "origin/main..HEAD")) {
    throw new Error("main has commits that aren't on GitHub");
  }
  const changedPaths = git(path, "diff", "--name-only", "HEAD", "origin/main");
  const commits = git(path, "rev-list", "--count", "HEAD..origin/main");
  git(path, "merge", "--ff-only", "origin/main");
  return {
    commits: Number(commits),
    lockChanged: changedPaths.split("\n").includes("package-lock.json"),
  };
}

function removeWorktree(mainPath, { path, branch }, lastCommit) {
  git(mainPath, "worktree", "remove", path);
  // `git branch -d` refuses when the main checkout is behind. This deletes the
  // branch only if it still ends at the commit that was merged.
  git(mainPath, "update-ref", "-d", `refs/heads/${branch}`, lastCommit);
  // The branch's settings, which `update-ref` leaves behind. It may have none.
  spawnSync("git", [
    "-C",
    mainPath,
    "config",
    "--remove-section",
    `branch.${branch}`,
  ]);
}

/**
 * Does every step it can. `mergedCommits` gives the last commit of each merged
 * PR from a branch.
 *
 * @param {{
 *   startedFrom: string,
 *   mergedCommits: (branch: string) => string[],
 *   supabase: { isRunning: (main: string) => boolean, migrate: (main: string) => void },
 * }} options
 */
export function tidy({ startedFrom, mergedCommits, supabase }) {
  const [main, ...others] = checkouts(startedFrom);
  /** @type {{ done: string[], kept: string[], next: string[] }} */
  const report = { done: [], kept: [], next: [] };
  /** Whether a step worked. If not, the report says why. */
  const step = (name, run) => {
    try {
      run();
      return true;
    } catch (error) {
      const why = error.stderr?.trim() || error.message;
      report.kept.push(`${name}: ${why}`);
      return false;
    }
  };

  const fetched = step("fetch", () => {
    git(main.path, "fetch", "--prune", "origin");
    report.done.push("fetched from GitHub");
  });

  const upToDate = step("main checkout", () => {
    if (!fetched) throw new Error("the fetch failed");
    const { commits, lockChanged } = updateMain(main);
    report.done.push(
      commits
        ? `updated the main checkout, new commits: ${commits}`
        : "the main checkout was up to date",
    );
    if (lockChanged) {
      report.next.push(
        `run \`npm ci\` in ${main.path}, because package-lock.json changed`,
      );
    }
  });

  step("migrations", () => {
    if (!upToDate) throw new Error("the main checkout isn't up to date");
    if (!supabase.isRunning(main.path)) {
      throw new Error("local Supabase isn't running");
    }
    supabase.migrate(main.path);
    report.done.push("the local database has every migration on main");
  });

  const home = join(main.path, ".claude", "worktrees");
  const worktrees = others.filter(({ path }) => isInside(path, home));
  for (const worktree of worktrees) {
    const { path, branch } = worktree;
    const name = relative(home, path);
    step(name, () => {
      if (!existsSync(path)) {
        throw new Error(
          "its folder is gone, and `git worktree prune` makes git forget it",
        );
      }
      const merged = branch ? mergedCommits(branch) : [];
      const lastCommit = git(path, "rev-parse", "HEAD");
      const reasons = whyKept({
        branch,
        lastCommit,
        mergedCommits: merged,
        changedFiles: changedFilesIn(path),
        programs: programsIn(path),
        startedHere: isInside(startedFrom, path),
        holdsWorktree: others.some(
          (other) => other !== worktree && isInside(other.path, path),
        ),
      });
      if (reasons.length) throw new Error(reasons.join("; "));
      removeWorktree(main.path, worktree, lastCommit);
      report.done.push(`removed ${name} and its branch ${branch}`);
    });
  }

  const folders = existsSync(home)
    ? readdirSync(home, { withFileTypes: true }).filter((f) => f.isDirectory())
    : [];
  for (const { name } of folders) {
    if (!worktrees.some(({ path }) => isInside(path, join(home, name)))) {
      report.kept.push(`${name}: it isn't a worktree`);
    }
  }
  return report;
}

function main() {
  const startedFrom = process.cwd();
  const { done, kept, next } = tidy({
    startedFrom,
    mergedCommits: (branch) =>
      JSON.parse(
        execFileSync(
          "gh",
          [
            ...["pr", "list", "--state", "merged", "--head", branch],
            ...["--json", "headRefOid"],
          ],
          { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
        ),
      ).map((pr) => pr.headRefOid),
    supabase: {
      isRunning: (folder) => {
        const { status, error } = spawnSync("supabase", [
          "status",
          "--workdir",
          folder,
        ]);
        if (error) throw error;
        return status === 0;
      },
      migrate: (folder) =>
        execFileSync("supabase", ["migration", "up", "--workdir", folder], {
          stdio: ["ignore", "inherit", "inherit"],
        }),
    },
  });

  const show = (title, lines) => {
    if (lines.length) console.log(`\n${title}\n- ${lines.join("\n- ")}`);
  };
  show("Done", done);
  show("Skipped or kept", kept);
  show("Next", next);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
