import Link from "next/link";

import { createClient } from "@/lib/supabase/server";
import { resultsLink } from "@/lib/results/link";
import type { LeagueRef } from "@/lib/leagues/address";

export async function ResultsLink({
  league: { leagueId, names },
  isAdmin,
}: {
  league: LeagueRef;
  isAdmin: boolean;
}) {
  const supabase = await createClient();
  const { data: league, error: leagueError } = await supabase
    .from("league")
    .select("visibility, results_slug")
    .eq("id", leagueId)
    .maybeSingle();
  if (leagueError) throw new Error(leagueError.message);
  if (!league) return null;

  const link = resultsLink({
    visibility: league.visibility,
    slug: league.results_slug,
    isAdmin,
    league: names,
  });

  const className = "text-sm text-muted-foreground";
  if (link.kind === "results") {
    return (
      <a
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        className={`${className} underline underline-offset-4`}
      >
        View public results ↗
      </a>
    );
  }
  return link.href ? (
    <Link
      href={link.href}
      className={`${className} underline underline-offset-4`}
    >
      Results are private
    </Link>
  ) : (
    <span className={className}>Results are private</span>
  );
}
