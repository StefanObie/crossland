import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";

import { env } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

import type { PoolLength } from "./points";
import type { ResultsAthleteRow, ResultsPointsRow } from "./shape";

/** What league_results (supabase/schemas/) returns. */
export interface LeagueResults {
  league_id: number;
  name: string;
  organization_name: string;
  league_date: string;
  season: number;
  visibility: "public" | "protected";
  /** The pool the swim session was held in, which decides swim points. */
  pool_length_m: PoolLength;
  /** Run heats in the League, and how many of them are Closed. */
  heats_total: number;
  heats_closed: number;
  athletes: ResultsAthleteRow[];
  points_table: ResultsPointsRow[];
}

/** The cache tag of one League's results page, by its current slug. */
export function resultsTag(slug: string): string {
  return `results:${slug}`;
}

/** The same page's cache tag by League, for whoever can't know the slug. */
export function leagueResultsTag(leagueId: number): string {
  return `results-league:${leagueId}`;
}

/**
 * A League's published results by slug, or null when no Public or Protected
 * League has that slug or its Association's results are hidden. Read with no session at all, as a spectator would,
 * so nothing here can see more than the anonymous function returns. Cached
 * until a heat is closed or reopened, the League's Visibility or slug
 * changes (see lib/results/actions.ts), or an entered athlete's age is
 * corrected or given on a Late entry (see lib/leagues/actions.ts).
 *
 * Nothing expires it when the maintainer hides the Association's results or
 * shows them again (#93), and that has to show within an hour. An answer can
 * be kept three times over, so the times together stay under the hour: here
 * for 15 minutes (`revalidate`), in a stored page made from it for 30
 * (`expire`), and then in the visitor's browser for 5 (`stale`).
 */
export async function getLeagueResults(
  slug: string,
): Promise<LeagueResults | null> {
  "use cache";
  cacheTag(resultsTag(slug));
  cacheLife({ stale: 5 * 60, revalidate: 15 * 60, expire: 30 * 60 });

  const supabase = createClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await supabase.rpc("league_results", { slug });
  // A failed read is not "no such League": throwing keeps it out of the
  // cache and shows the error page instead of a cached not-found.
  if (error) throw new Error(error.message);
  const results = data as LeagueResults | null;
  if (results) cacheTag(leagueResultsTag(results.league_id));
  return results;
}
