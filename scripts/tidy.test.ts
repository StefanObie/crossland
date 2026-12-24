import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearGitEnv } from "./clear-git-env";
import { tidy, whyKept } from "./tidy.mjs";

describe("whyKept", () => {
  const finished = {
    branch: "issue-1",
    lastCommit: "aaa",
    mergedCommits: ["aaa"],
    changedFiles: 0,
    programs: [],
    startedHere: false,
    holdsWorktree: false,
  };

  it("lets a finished worktree go", () => {
    expect(whyKept(finished)).toEqual([]);
  });

  it("looks at every merged PR of a branch that was used twice", () => {
    expect(whyKept({ ...finished, mergedCommits: ["old", "aaa"] })).toEqual([]);
  });

  it.each([
    ["has no merged PR", { mergedCommits: [] }, "issue-1 has no merged PR"],
    [
      "has commits after the merge",
      { lastCommit: "bbb" },
      "the last commit of issue-1 isn't the one that was merged",
    ],
    ["isn't on a branch", { branch: null }, "it isn't on a branch"],
    [
      "has one changed file",
      { changedFiles: 1 },
      "1 changed or untracked file",
    ],
    ["has changed files", { changedFiles: 2 }, "2 changed or untracked files"],
    [
      "has a program running in it",
      { programs: ["node (12)", "bash (34)"] },
      "in use by node (12), bash (34)",
    ],
    [
      "is where the command was started",
      { startedHere: true, programs: ["npm (12)"] },
      "tidy was started from it",
    ],
    [
      "has another worktree inside it",
      { holdsWorktree: true },
      "another worktree is inside it",
    ],
  ])("keeps a worktree that %s", (_, change, reason) => {
    expect(whyKept({ ...finished, ...change })).toEqual([reason]);
  });

  it("gives every reason", () => {
    const busy = {
      mergedCommits: [],
      changedFiles: 1,
      programs: ["node (12)"],
    };
    expect(whyKept({ ...finished, ...busy })).toHaveLength(3);
  });
});

describe("tidy", () => {
  let dir: string;
  let main: string;
  /** GitHub's answer: the last commits of the merged PRs, by branch. */
  let merged: Record<string, string[]>;
  let supabase: { isRunning: () => boolean; migrate: (main: string) => void };

  const git = (folder: string, ...args: string[]) =>
    execFileSync("git", ["-C", folder, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const commit = (folder: string, file: string, content = file) => {
    writeFileSync(join(folder, file), content);
    git(folder, "add", "-A");
    git(folder, "commit", "-qm", file);
    return git(folder, "rev-parse", "HEAD");
  };
  const worktree = (name: string) => join(main, ".claude/worktrees", name);
  const addWorktree = (name: string) => {
    git(main, "worktree", "add", "-q", "-b", name, worktree(name));
    return worktree(name);
  };
  /** A worktree whose PR was merged on GitHub, which deleted the branch there. */
  const addFinished = (name: string, file = `${name}.md`) => {
    const folder = addWorktree(name);
    merged[name] = [commit(folder, file)];
    git(folder, "push", "-q", "-u", "origin", name);
    const github = join(dir, "someone-else");
    git(github, "pull", "-q", "origin", "main");
    git(github, "fetch", "-q");
    git(github, "merge", "-q", "--no-ff", "-m", "merge", `origin/${name}`);
    git(github, "push", "-q", "origin", "main", `:${name}`);
    return folder;
  };
  const branches = () =>
    git(main, "branch", "--format=%(refname:short)").split("\n");
  const run = (startedFrom = main) =>
    tidy({
      startedFrom,
      mergedCommits: (branch: string) => merged[branch] ?? [],
      supabase,
    });

  beforeEach(() => {
    clearGitEnv();
    for (const who of ["AUTHOR", "COMMITTER"]) {
      vi.stubEnv(`GIT_${who}_NAME`, "t");
      vi.stubEnv(`GIT_${who}_EMAIL`, "t@example.com");
    }
    dir = realpathSync(mkdtempSync(join(tmpdir(), "tidy-")));
    main = join(dir, "main");
    merged = {};
    supabase = { isRunning: () => true, migrate: vi.fn() };

    git(dir, "init", "-q", "--bare", "-b", "main", "github.git");
    git(dir, "clone", "-q", "github.git", "main");
    writeFileSync(
      join(main, ".gitignore"),
      "/.claude/worktrees/\n.env.local\n",
    );
    commit(main, "package-lock.json", "1");
    git(main, "push", "-q", "origin", "main");
    git(dir, "clone", "-q", "github.git", "someone-else");
  });
  afterEach(() => {
    rmSync(dir, { recursive: true });
    vi.unstubAllEnvs();
  });

  it("updates main, migrates, and removes a finished worktree and its branch", () => {
    const folder = addFinished("issue-1");
    writeFileSync(join(folder, ".env.local"), "ignored by git");

    const { done, kept, next } = run();

    expect(existsSync(folder)).toBe(false);
    expect(branches()).toEqual(["main"]);
    expect(git(main, "branch", "-r")).not.toContain("issue-1");
    expect(existsSync(join(main, "issue-1.md"))).toBe(true);
    expect(supabase.migrate).toHaveBeenCalledExactlyOnceWith(main);
    expect(done).toHaveLength(4);
    expect(kept).toEqual([]);
    expect(next).toEqual([]);
  });

  it("says to run npm ci when package-lock.json changed", () => {
    addFinished("issue-1", "package-lock.json");
    expect(run().next).toEqual([expect.stringContaining("npm ci")]);
  });

  it("keeps a new worktree without commits of its own", () => {
    const folder = addWorktree("issue-2");
    expect(run().kept).toEqual(["issue-2: issue-2 has no merged PR"]);
    expect(existsSync(folder)).toBe(true);
    expect(branches()).toContain("issue-2");
  });

  it("keeps a worktree with a commit after the merge", () => {
    const folder = addFinished("issue-1");
    commit(folder, "later.md");
    expect(run().kept).toEqual([
      "issue-1: the last commit of issue-1 isn't the one that was merged",
    ]);
    expect(existsSync(join(folder, "later.md"))).toBe(true);
  });

  it("keeps a worktree with an untracked file", () => {
    const folder = addFinished("issue-1");
    writeFileSync(join(folder, "notes.md"), "");
    expect(run().kept).toEqual(["issue-1: 1 changed or untracked file"]);
    expect(existsSync(join(folder, "notes.md"))).toBe(true);
  });

  it("keeps a worktree that a program runs in", async () => {
    const folder = addFinished("issue-1");
    mkdirSync(join(folder, "lib"));
    const program = spawn("sleep", ["60"], { cwd: join(folder, "lib") });
    try {
      await new Promise((resolve) => program.once("spawn", resolve));
      expect(run().kept).toEqual([`issue-1: in use by sleep (${program.pid})`]);
    } finally {
      program.kill();
    }
    expect(existsSync(folder)).toBe(true);
  });

  it("keeps the worktree it was started from, and tidies the rest", () => {
    const here = addFinished("issue-1");
    const other = addFinished("issue-2");
    expect(run(here).kept).toEqual(["issue-1: tidy was started from it"]);
    expect(existsSync(here)).toBe(true);
    expect(existsSync(other)).toBe(false);
    expect(supabase.migrate).toHaveBeenCalledExactlyOnceWith(main);
  });

  it("keeps a finished worktree with another worktree inside it", () => {
    const outer = addFinished("issue-1");
    const inner = join(outer, ".claude/worktrees/issue-2");
    git(outer, "worktree", "add", "-q", "-b", "issue-2", inner);
    writeFileSync(join(inner, "work.md"), "");
    expect(run().kept).toContain("issue-1: another worktree is inside it");
    expect(existsSync(join(inner, "work.md"))).toBe(true);
  });

  it("says when a worktree's folder is gone", () => {
    rmSync(addWorktree("issue-1"), { recursive: true });
    expect(run().kept).toEqual([
      "issue-1: its folder is gone, and `git worktree prune` makes git forget it",
    ]);
  });

  it("keeps a folder that isn't a worktree", () => {
    mkdirSync(worktree("leftover"), { recursive: true });
    expect(run().kept).toEqual(["leftover: it isn't a worktree"]);
    expect(existsSync(worktree("leftover"))).toBe(true);
  });

  it("leaves a worktree outside .claude/worktrees alone", () => {
    const folder = addFinished("issue-1");
    git(main, "worktree", "move", folder, join(dir, "elsewhere"));
    run();
    expect(existsSync(join(dir, "elsewhere"))).toBe(true);
  });

  it.each([
    [
      "with uncommitted changes",
      () => writeFileSync(join(main, "package-lock.json"), "mine"),
      "main checkout: it has uncommitted changes",
    ],
    [
      "on another branch",
      () => git(main, "checkout", "-q", "-b", "other"),
      "main checkout: it is on other, not on main",
    ],
    [
      "with commits that GitHub doesn't have",
      () => commit(main, "unpushed.md"),
      "main checkout: main has commits that aren't on GitHub",
    ],
  ])(
    "leaves a main checkout %s, skips the migrations and removes the worktree",
    (_, change, reason) => {
      const folder = addFinished("issue-1");
      change();
      const before = git(main, "rev-parse", "HEAD");

      expect(run().kept).toEqual([
        reason,
        "migrations: the main checkout isn't up to date",
      ]);

      expect(git(main, "rev-parse", "HEAD")).toBe(before);
      expect(supabase.migrate).not.toHaveBeenCalled();
      expect(existsSync(folder)).toBe(false);
      expect(branches()).not.toContain("issue-1");
    },
  );

  it("says when local Supabase isn't running, and still removes worktrees", () => {
    const folder = addFinished("issue-1");
    supabase.isRunning = () => false;
    expect(run().kept).toEqual(["migrations: local Supabase isn't running"]);
    expect(supabase.migrate).not.toHaveBeenCalled();
    expect(existsSync(folder)).toBe(false);
  });

  it("still removes worktrees when a migration fails", () => {
    const folder = addFinished("issue-1");
    supabase.migrate = () => {
      throw new Error("no such column");
    };
    expect(run().kept).toEqual(["migrations: no such column"]);
    expect(existsSync(folder)).toBe(false);
  });

  it("changes nothing when GitHub can't be reached", () => {
    const folder = addFinished("issue-1");
    git(main, "remote", "set-url", "origin", join(dir, "gone.git"));
    const { done, kept } = tidy({
      startedFrom: main,
      mergedCommits: () => {
        throw new Error("no connection");
      },
      supabase,
    });
    expect(done).toEqual([]);
    expect(kept).toEqual([
      expect.stringMatching(/^fetch: .*gone\.git/),
      "main checkout: the fetch failed",
      "migrations: the main checkout isn't up to date",
      "issue-1: no connection",
    ]);
    expect(existsSync(folder)).toBe(true);
  });

  it("keeps a locked worktree, because it never uses force", () => {
    const folder = addFinished("issue-1");
    git(main, "worktree", "lock", folder);
    expect(run().kept).toEqual([expect.stringContaining("locked")]);
    expect(existsSync(folder)).toBe(true);
    expect(branches()).toContain("issue-1");
  });
});
