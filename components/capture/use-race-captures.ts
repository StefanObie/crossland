"use client";

import { useEffect, useRef, useState } from "react";

import type {
  CaptureRow,
  CaptureStore,
  RaceCaptures,
} from "@/lib/offline/race-captures";

/**
 * Keeps a Race open in the offline store while its Capture screen shows.
 * `serverCaptures` is the page's copy of the Race's Captures.
 */
export function useRaceCaptures<Row extends CaptureRow, Values>(
  store: CaptureStore<Row, Values>,
  leagueId: number,
  runHeat: number,
  serverCaptures: Row[],
) {
  const [state, setState] = useState<RaceCaptures<Row> | null>(null);
  const openRace = useRef<ReturnType<typeof store.open> | null>(null);

  useEffect(() => {
    const opened = store.open({ leagueId, runHeat }, serverCaptures, setState);
    openRace.current = opened;
    return () => opened.close();
    // The server's copy only matters when the Race opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, leagueId, runHeat]);

  return {
    captures: state?.captures ?? [],
    next: state?.next ?? 1,
    loaded: state !== null,
    async record(values: Values) {
      await openRace.current?.record(values);
    },
    async voidCapture(id: string, reason: string) {
      await openRace.current?.void(id, reason);
    },
    async replace(id: string, reason: string, values: Values) {
      return (await openRace.current?.replace(id, reason, values)) ?? false;
    },
  };
}
