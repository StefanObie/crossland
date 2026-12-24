"use client";

import { useEffect, useRef, useState } from "react";

import { offlineStore } from "@/lib/offline/app-store";

export interface RemoteLeagueRace {
  started_at: string | null;
  device_id: string | null;
}

/**
 * When a heat started, kept open in the offline store while the Timer screen
 * shows. `remoteLeagueRace` is the page's copy of the heat.
 */
export function useHeatStart(
  leagueId: number,
  runHeat: number,
  remoteLeagueRace: RemoteLeagueRace | null,
) {
  // Undefined until the phone's storage has been read.
  const [startedAt, setStartedAt] = useState<string | null>();
  const openHeat = useRef<ReturnType<
    typeof offlineStore.heatStarts.open
  > | null>(null);

  useEffect(() => {
    const opened = offlineStore.heatStarts.open(
      { leagueId, runHeat },
      remoteLeagueRace,
      setStartedAt,
    );
    openHeat.current = opened;
    return () => opened.close();
    // The server's copy only matters when the heat opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueId, runHeat]);

  return {
    // Wall-clock ms (Date.now() epoch), not performance.now(): the clock has
    // to outlive the tab, such as a phone handed to someone else.
    startedAtMs: startedAt ? new Date(startedAt).getTime() : null,
    loaded: startedAt !== undefined,
    async start(at: string) {
      await openHeat.current?.start(at);
    },
    async reset() {
      await openHeat.current?.reset();
    },
  };
}
