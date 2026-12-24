import { execFileSync } from "node:child_process";

/**
 * Runs SQL on the local database. The tests use it instead of the API, which
 * lets nobody delete a capture. Without `--agent no`, the output has another
 * shape when an AI agent runs the tests.
 */
export function runSql(sql: string): string {
  return execFileSync(
    "npx",
    ["supabase", "db", "query", "--agent", "no", "--output", "json", sql],
    { stdio: ["ignore", "pipe", "pipe"] },
  ).toString();
}

/** The rows a select finds in the local database. */
export function query<Row>(select: string): Row[] {
  return JSON.parse(runSql(select));
}
