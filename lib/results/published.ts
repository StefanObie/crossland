import { cacheLife, cacheTag, updateTag } from "next/cache";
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

// The published results of a League (#83). Only this module knows how they're
// cached: whatever changes what they show, or where, calls
// publishedResultsChanged with the League, and needs no slug or Results link.

function leagueTag(leagueId: number): string {
  return `results-league:${leagueId}`;
}

// On every "no League has this slug" answer. Any change may be what gives a
// League that slug, and the answer itself can't name one.
const NOT_FOUND_TAG = "results:not-found";

/**
 * A League's published results by slug, or null when no Public or Protected
 * League has that slug. Read with no session at all, as a spectator would,
 * so nothing here can see more than the anonymous function returns. Cached
 * until publishedResultsChanged names the League; the hour is only a safety
 * net.
 */
export async function getLeagueResults(
  slug: string,
): Promise<LeagueResults | null> {
  "use cache";
  cacheLife("hours");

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
  cacheTag(results ? leagueTag(results.league_id) : NOT_FOUND_TAG);
  return results;
}

/**
 * Says that what these Leagues publish, or their results address, has changed,
 * so the next reload shows it. Call it from a Server Action, once the change
 * is saved. It never throws: the change stands, and the cache's hour catches
 * up.
 */
export function publishedResultsChanged(...leagueIds: number[]): void {
  if (leagueIds.length === 0) return;
  try {
    for (const leagueId of leagueIds) updateTag(leagueTag(leagueId));
    updateTag(NOT_FOUND_TAG);
  } catch (error) {
    console.error("results: refresh failed", leagueIds, error);
  }
}
