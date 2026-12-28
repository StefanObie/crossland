import { Suspense } from "react";

import { settingsGroups } from "@/lib/access/roles";
import { findLeague } from "@/lib/access/league-access";
import { leagueAddress, type LeagueNames } from "@/lib/leagues/address";
import { SETTINGS_TITLE } from "@/lib/leagues/settings-screens";
import { SettingsNav } from "@/components/leagues/settings-nav";

export default function LeagueSettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<LeagueNames>;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Suspense>
        <SettingsPhases params={params} />
      </Suspense>
      {children}
    </div>
  );
}

// The screens themselves show "no access", and a bad address not-found.
async function SettingsPhases({ params }: { params: Promise<LeagueNames> }) {
  const league = await findLeague(await params);
  if (!league) return null;

  return (
    <SettingsNav
      home={leagueAddress(league.ref.names, "settings")}
      phases={settingsGroups(league.access).map((group) => ({
        title: group.title,
        links: group.screens.map((screen) => ({
          title: SETTINGS_TITLE[screen],
          href: leagueAddress(league.ref.names, screen),
        })),
      }))}
    />
  );
}
