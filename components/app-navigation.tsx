"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { AppBottomNav } from "@/components/app-bottom-nav";
import { AppHeaderNav } from "@/components/app-header-nav";
import { AppSidebar } from "@/components/app-sidebar";
import { CreateLeagueForm } from "@/components/leagues/create-league-form";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Landing } from "@/lib/associations/landing";
import type { MyAssociation } from "@/lib/associations/memberships";
import { visitedOrganization, type HeaderLeague } from "@/lib/header/header";
import {
  isHeatScreen,
  navModel,
  type NavTeamEntry,
} from "@/lib/navigation/navigation";

/** Every signed-in page's fixed navigation: top header and bottom bar on a
 * phone, sidebar from `lg`. */
export function AppNavigation({
  associations,
  leagues,
  team,
  remembered,
  today,
  email,
}: {
  associations: MyAssociation[];
  leagues: HeaderLeague[];
  team: NavTeamEntry[];
  remembered: Landing | null;
  today: string;
  email: string | null;
}) {
  const pathname = usePathname();
  const [creating, setCreating] = useState(false);
  const model = navModel({
    pathname,
    associations,
    leagues,
    team,
    remembered,
    today,
  });
  const { newLeagueIn } = model;
  const visited = visitedOrganization(pathname, associations);
  useEffect(() => {
    // Offline it is simply not remembered.
    if (visited) navigator.sendBeacon("/associations/visited", visited);
  }, [visited]);
  const onCreateLeague = () => setCreating(true);

  return (
    <>
      <AppHeaderNav
        model={model}
        associations={associations}
        email={email}
        onCreateLeague={onCreateLeague}
      />
      <AppSidebar
        model={model}
        associations={associations}
        email={email}
        profileActive={pathname === "/profile"}
        onCreateLeague={onCreateLeague}
      />
      <AppBottomNav model={model} />

      {newLeagueIn && (
        <Dialog open={creating} onOpenChange={setCreating}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New league in {newLeagueIn.name}</DialogTitle>
            </DialogHeader>
            <CreateLeagueForm organizationId={newLeagueIn.id} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** Room at the end of a page for the phone's bottom bar. A per-heat screen
 * makes its own room for its own bar. */
export function BottomNavSpacer() {
  const pathname = usePathname();
  if (isHeatScreen(pathname)) return null;
  return (
    <div
      aria-hidden
      className="h-[calc(5rem+env(safe-area-inset-bottom))] shrink-0 lg:hidden"
    />
  );
}
