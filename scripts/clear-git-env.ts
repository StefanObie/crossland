import { vi } from "vitest";

/** Git sets these inside a hook, and they would point a test at this repo. */
export function clearGitEnv() {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("GIT_")) vi.stubEnv(key, undefined);
  }
}
