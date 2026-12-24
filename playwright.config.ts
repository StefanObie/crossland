import { defineConfig, devices } from "@playwright/test";

// Its own port, so it can run next to `npm run dev`.
const appUrl = "http://localhost:3100";

/** For the browser tests: see the README for what they need. */
export default defineConfig({
  testDir: "e2e",
  // Not `.test.ts`, which `npm test` picks up.
  testMatch: "*.spec.ts",
  // One file after another, because they share a database.
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    ...devices["Pixel 7"],
    baseURL: appUrl,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    // Always builds, so it never tests an old build.
    command: "npm run build && npm run start -- --port 3100",
    url: appUrl,
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
