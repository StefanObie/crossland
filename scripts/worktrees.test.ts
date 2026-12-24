import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mainCheckout } from "./worktrees.mjs";

describe("the main checkout", () => {
  let main: string;
  const git = (...args: string[]) => execFileSync("git", ["-C", main, ...args]);

  beforeEach(() => {
    // Git sets these inside a hook, and they would point at this repo.
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("GIT_")) vi.stubEnv(key, undefined);
    }
    main = realpathSync(mkdtempSync(join(tmpdir(), "main checkout-")));
    git("init", "-q", "-b", "main");
    git("config", "user.name", "t");
    git("config", "user.email", "t@example.com");
    git("commit", "-q", "--allow-empty", "-m", "first");
  });
  afterEach(() => {
    rmSync(main, { recursive: true });
    vi.unstubAllEnvs();
  });

  it("is found from a worktree and from a folder inside it", () => {
    const worktree = join(main, ".claude/worktrees/issue-1");
    git("worktree", "add", "-q", "-b", "issue-1", worktree);
    mkdirSync(join(worktree, "lib"));
    expect(mainCheckout(worktree)).toBe(main);
    expect(mainCheckout(join(worktree, "lib"))).toBe(main);
  });

  it("is the checkout itself when there is only one, as in GitHub Actions", () => {
    expect(mainCheckout(main)).toBe(main);
  });

  it("is the working folder that db:start gives Supabase in a worktree", () => {
    const worktree = join(main, ".claude/worktrees/issue-1");
    git("worktree", "add", "-q", "-b", "issue-1", worktree);
    const bin = join(main, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "supabase"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', {
      mode: 0o755,
    });
    const given = execFileSync(
      process.execPath,
      [join(__dirname, "db-start.mjs")],
      {
        cwd: worktree,
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
        encoding: "utf8",
      },
    ).split("\n");
    expect(given.slice(0, 3)).toEqual(["start", "--workdir", main]);
  });
});
