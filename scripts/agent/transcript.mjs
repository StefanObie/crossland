#!/usr/bin/env node
// Downloads and unlocks the transcript of an agent's run, for the `retro` skill.
// Only the maintainer's machines hold the key.
//
// Usage: npm run agent:transcript <run id>

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const run = process.argv[2];
if (!/^\d+$/.test(run ?? "")) {
  console.error("Usage: npm run agent:transcript <run id>");
  process.exit(1);
}
const key =
  process.env.AGENT_TRANSCRIPT_KEY ??
  join(homedir(), ".config/crossland/agent-transcripts.key");
const dir = mkdtempSync(join(tmpdir(), `agent-${run}-`));
const shell = (...args) =>
  execFileSync(args[0], args.slice(1), { stdio: "inherit" });

shell("gh", "run", "download", run, "--name", "transcript", "--dir", dir);
const locked = join(dir, "transcript.tar.gz.age");
const open = join(dir, "transcript.tar.gz");
shell("age", "--decrypt", "--identity", key, "--output", open, locked);
shell("tar", "-xzf", open, "-C", dir);
rmSync(locked);
rmSync(open);
console.log(`Transcript of run ${run}: ${dir}/projects`);
