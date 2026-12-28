import { Suspense } from "react";
import Link from "next/link";
import { SettingsIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { hasSettings } from "@/lib/access/roles";
import { findLeague } from "@/lib/access/league-access";
import { leagueAddress, type LeagueNames } from "@/lib/leagues/address";

export default function LeagueLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<LeagueNames>;
}) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<div className="h-14" />}>
        <LeagueHeader params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function LeagueHeader({ params }: { params: Promise<LeagueNames> }) {
  const league = await findLeague(await params);
  // Someone without a Role on it: the page below shows them "no access".
  if (!league) return null;

  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[22px] font-medium leading-tight">
          <Link
            href={leagueAddress(league.ref.names)}
            className="hover:underline"
          >
            {league.name}
          </Link>
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {league.leagueDate} · Season {league.season}
        </p>
      </div>
      {hasSettings(league.access) && (
        <Button
          asChild
          variant="ghost"
          size="icon"
          className="-mr-2 -mt-2 size-11 shrink-0 [&_svg]:size-5"
        >
          <Link
            href={leagueAddress(league.ref.names, "settings")}
            aria-label="League settings"
          >
            <SettingsIcon aria-hidden />
          </Link>
        </Button>
      )}
    </div>
  );
}
