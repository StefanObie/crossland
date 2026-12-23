#!/usr/bin/env node
// Writes .env.local with the settings of the running local Supabase, so the app
// can start and build. It never replaces an existing file, which may hold keys
// that exist nowhere else.
//
// Usage: npm run env:local

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const status = JSON.parse(
  execFileSync("npx", ["supabase", "status", "-o", "json"], {
    stdio: ["ignore", "pipe", "inherit"],
  }).toString(),
);

const content = `NEXT_PUBLIC_SUPABASE_URL=${status.API_URL}
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}
INVITE_MEMBERS_EMAIL_SECRET_KEY=${status.SECRET_KEY}
`;

try {
  writeFileSync(".env.local", content, { flag: "wx" });
  console.log("Wrote .env.local for the local Supabase.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log(".env.local already exists, so it was left as it is.");
}
