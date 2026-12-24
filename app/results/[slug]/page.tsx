import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getLeagueResults } from "@/lib/results/published";
import { shapeResults } from "@/lib/results/shape";
import { ResultsView } from "@/components/results/results-view";

// Anyone can open this page, signed in or not. A slug that matches no
// Public or Protected League is not-found, so a League's existence is never
// revealed. That includes a Private League's former address, and any League of
// an Association whose results are hidden.

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const results = await getLeagueResults(slug);
  if (!results) return {};
  return {
    title: `${results.name} results`,
    // A Protected League's link is meant for the people who were given it.
    robots: results.visibility === "protected" ? { index: false } : undefined,
  };
}

export default function ResultsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={<p className="text-muted-foreground">Loading results…</p>}
    >
      <Results params={params} />
    </Suspense>
  );
}

async function Results({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const results = await getLeagueResults(slug);
  if (!results) notFound();

  const groups = shapeResults(
    results.athletes,
    results.points_table,
    results.pool_length_m,
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <div>
        <p className="text-sm text-muted-foreground">
          {results.organization_name}
        </p>
        <h1 className="text-2xl font-bold">{results.name}</h1>
        <p className="text-sm text-muted-foreground">
          {results.league_date} · Season {results.season}
        </p>
        <p className="text-sm text-muted-foreground">
          {results.heats_closed} of {results.heats_total} run heats closed
        </p>
      </div>

      <ResultsView groups={groups} />

      <p className="text-xs text-muted-foreground">
        Points include age bonus points based on recorded ages and are not
        official SA Biathlon points.
      </p>
    </div>
  );
}
