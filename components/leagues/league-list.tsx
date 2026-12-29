import Link from "next/link";

import { createClient } from "@/lib/supabase/server";
import type { MyOrganization } from "@/lib/associations/memberships";
import {
  leagueAddress,
  leagueNames,
  type LeagueNames,
} from "@/lib/leagues/address";
import { splitLeagues } from "@/lib/leagues/split";
import { leagueToday } from "@/lib/leagues/today";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * The Leagues an Organization hosts, by date. Without one, those of the whole
 * Association, each with its host.
 */
export async function LeagueList({
  associationId,
  host,
}: {
  associationId: number;
  host: MyOrganization | null;
}) {
  const supabase = await createClient();
  const [
    { data: leagues, error },
    { data: withoutRole, error: withoutRoleError },
  ] = await Promise.all([
    supabase
      .from("league")
      .select(
        "id, name, league_date, season, address_name, organization(name, address_name, association(address_name))",
      )
      .eq("association_id", associationId),
    supabase.rpc("leagues_without_role", {
      target_association_id: associationId,
    }),
  ]);
  const failed = error ?? withoutRoleError;
  if (failed) {
    return <p className="text-sm text-destructive">{failed.message}</p>;
  }

  const listed: ListedLeague[] = [
    ...(leagues ?? []).map((league) => ({
      name: league.name,
      league_date: league.league_date,
      organization_name: league.organization.name,
      withRole: {
        id: league.id,
        season: league.season,
        names: leagueNames(league),
      },
    })),
    ...(withoutRole ?? []).map((league) => ({ ...league, withRole: null })),
  ];
  const { upcoming, past } = splitLeagues(
    // No two Organizations of an Association share a name.
    listed.filter((l) => host === null || l.organization_name === host.name),
    leagueToday(),
  );
  const showHost = host === null;

  return (
    <>
      <LeagueGroup title="Upcoming" leagues={upcoming} showHost={showHost} />
      <LeagueGroup title="Past" leagues={past} showHost={showHost} />
    </>
  );
}

/** A League in the list. `withRole` is what only someone with a Role on
 * it gets, and null for everyone else. */
type ListedLeague = {
  name: string;
  league_date: string;
  organization_name: string;
  withRole: { id: number; season: number; names: LeagueNames } | null;
};

function LeagueGroup({
  title,
  leagues,
  showHost,
}: {
  title: string;
  leagues: ListedLeague[];
  showHost: boolean;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {leagues.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No {title.toLowerCase()} leagues.
        </p>
      ) : (
        leagues.map((league, index) =>
          league.withRole ? (
            <Link
              key={league.withRole.id}
              href={leagueAddress(league.withRole.names)}
            >
              <LeagueCard
                league={league}
                showHost={showHost}
                className="hover:bg-accent transition-colors"
              />
            </Link>
          ) : (
            // Two of these can look the same, and they have no id to tell them
            // apart by.
            <LeagueCard
              key={`without-role-${index}`}
              league={league}
              showHost={showHost}
              className="shadow-none"
            />
          ),
        )
      )}
    </section>
  );
}

function LeagueCard({
  league: { name, league_date, organization_name, withRole },
  showHost,
  className,
}: {
  league: ListedLeague;
  showHost: boolean;
  className: string;
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{name}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {league_date}
          {withRole && ` · Season ${withRole.season}`}
        </p>
        {showHost && (
          <p className="text-sm text-muted-foreground">{organization_name}</p>
        )}
        {!withRole && (
          <p className="text-sm text-muted-foreground">
            You&apos;re not on this league&apos;s team
          </p>
        )}
      </CardHeader>
    </Card>
  );
}
