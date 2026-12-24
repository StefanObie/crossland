#!/usr/bin/env node
// Starts local Supabase without the parts the app doesn't need. It always uses
// the main checkout's files: Supabase keeps using the folder it was started
// from, and a worktree is removed once its work is merged.
//
// Usage: npm run db:start

import { spawnSync } from "node:child_process";

import { mainCheckout } from "./worktrees.mjs";

const LEFT_OUT =
  "studio,imgproxy,mailpit,edge-runtime,logflare,vector,supavisor,postgres-meta";

const { status, error } = spawnSync(
  "supabase",
  [
    ...["start", "--workdir", mainCheckout(process.cwd())],
    ...["-x", LEFT_OUT, ...process.argv.slice(2)],
  ],
  { stdio: "inherit" },
);
if (error) throw error;
process.exitCode = status ?? 1;
