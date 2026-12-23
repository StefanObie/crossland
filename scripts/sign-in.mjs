#!/usr/bin/env node
// Opens a phone-sized browser signed in as a seeded user, without the emailed
// code. It only works with the local Supabase and its seed data.
//
// Usage: npm run sign-in <admin|timekeeper|placer|caller>
//
// The app must be running, at http://localhost:3000 or at APP_URL. Each role
// gets its own playwright-cli session, so several can be open at once:
//   npx playwright-cli -s=placer snapshot

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

const ROLES = ["admin", "timekeeper", "placer", "caller"];

/**
 * A Playwright storage state holding a fresh session for a seeded user. The
 * app's own Supabase client writes the cookies, so they always have the format
 * the app reads.
 */
export async function signedInState(role, appUrl) {
  const local = JSON.parse(
    execFileSync("npx", ["supabase", "status", "-o", "json"], {
      stdio: ["ignore", "pipe", "ignore"],
    }).toString(),
  );

  const admin = createClient(local.API_URL, local.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: `${role}@example.com`,
  });
  if (link.error) throw link.error;

  const cookies = [];
  const app = createServerClient(local.API_URL, local.PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => [],
      setAll: (set) => {
        for (const { name, value } of set) {
          cookies.push({
            name,
            value,
            domain: new URL(appUrl).hostname,
            path: "/",
            expires: -1,
            httpOnly: false,
            secure: false,
            sameSite: "Lax",
          });
        }
      },
    },
  });
  const { error } = await app.auth.verifyOtp({
    token_hash: link.data.properties.hashed_token,
    type: "email",
  });
  if (error) throw error;
  return { cookies, origins: [] };
}

async function main() {
  const role = process.argv[2];
  if (!ROLES.includes(role)) {
    console.error(`Usage: npm run sign-in <${ROLES.join("|")}>`);
    process.exitCode = 1;
    return;
  }
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const state = await signedInState(role, appUrl);

  const browser = (...args) =>
    execFileSync("npx", ["playwright-cli", `-s=${role}`, ...args], {
      stdio: ["ignore", "ignore", "inherit"],
    });
  const dir = mkdtempSync(join(tmpdir(), "sign-in-"));
  try {
    const file = join(dir, "state.json");
    writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
    browser("open", "--browser=chromium", "--mobile");
    browser("state-load", file);
    browser("goto", new URL("/organizations", appUrl).href);
  } finally {
    rmSync(dir, { recursive: true });
  }
  console.log(
    `Signed in as the ${role}. Control this browser with: npx playwright-cli -s=${role} <command>`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
