import { cacheLife } from "next/cache";
import { createClient } from "@supabase/supabase-js";

import { env } from "@/lib/env";
import { isLeagueToday } from "@/lib/leagues/today";
import type { Database } from "@/lib/supabase/database.types";

/** What featured_league (supabase/schemas/) returns, and whether it's
 * being hosted today rather than being the latest one before today. */
export interface FeaturedLeague {
  name: string;
  organization_name: string;
  league_date: string;
  results_slug: string;
  is_today: boolean;
}

/**
 * The Featured league, or null when none qualifies. Read with no session, as
 * a visitor would. Most changes, such as a League whose date arrives, show
 * after the minute of `revalidate`. When nobody has visited for a while, the
 * stored home page can be 30 minutes old (`expire`). The times together stay
 * under an hour, as in getLeagueResults, because a change to who may be
 * featured has to show by then (#93).
 */
export async function getFeaturedLeague(): Promise<FeaturedLeague | null> {
  "use cache";
  cacheLife({ stale: 5 * 60, revalidate: 60, expire: 30 * 60 });

  const supabase = createClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await supabase.rpc("featured_league");
  // A failed read is not "no Featured league": throwing keeps it out of the cache.
  if (error) throw new Error(error.message);
  const league = data[0];
  if (!league) return null;
  return { ...league, is_today: isLeagueToday(league.league_date) };
}
