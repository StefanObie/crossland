"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HeatContextBar } from "@/components/leagues/heat-context-bar";
import type { HeatMode } from "@/lib/access/roles";
import { FinishedCount } from "@/components/capture/finished-count";
import { CheckedInCount } from "@/components/call-room/checked-in-count";
import { useCheckIns } from "@/components/call-room/use-check-ins";
import type { CheckInFacts } from "@/lib/call-room/call-room";
import { OperatorNotes } from "@/components/capture/operator-notes";
import { HeatBanner } from "@/components/capture/heat-banner";
import { UnsentCount } from "@/components/capture/unsent-count";
import { HeatClosedNotice } from "@/components/capture/heat-closed-notice";
import { useHeatClosed } from "@/components/capture/use-heat-closed";
import { useRaceCaptures } from "@/components/capture/use-race-captures";
import {
  useHeatStart,
  type RemoteLeagueRace,
} from "@/components/capture/use-heat-start";
import type { HeatClosed } from "@/lib/capture/heat-closed";
import { noteAnchor } from "@/lib/capture/operator-note";
import { captureScreenState } from "@/lib/capture/screen-state";
import { offlineStore } from "@/lib/offline/app-store";
import { formatElapsed } from "@/lib/scan/time";
import type { TimeCapture as Capture } from "@/lib/offline/race-captures";
import type { LeagueRef } from "@/lib/leagues/address";

export function TimeCapture({
  league,
  runHeat,
  modes,
  heats,
  rosterSize,
  rosterAthleteNos,
  remoteCheckIns,
  remoteCaptures,
  remoteLeagueRace,
  remoteHeatClosed,
}: {
  league: LeagueRef;
  runHeat: number;
  /** The heat screens this Member can switch to. */
  modes: HeatMode[];
  heats: number[];
  rosterSize: number;
  /** This heat's roster, for the Call room's "Checked in 14 / 20". */
  rosterAthleteNos: number[];
  /** The League's run check-ins. */
  remoteCheckIns: CheckInFacts[];
  remoteCaptures: Capture[];
  remoteLeagueRace: RemoteLeagueRace | null;
  /** Undefined when the page couldn't read it; the phone's copy is used. */
  remoteHeatClosed: HeatClosed | undefined;
}) {
  const { leagueId } = league;
  const race = useRaceCaptures(
    offlineStore.times,
    leagueId,
    runHeat,
    remoteCaptures,
  );
  const { captures } = race;
  const heatStart = useHeatStart(leagueId, runHeat, remoteLeagueRace);
  const { startedAtMs } = heatStart;
  const loaded = heatStart.loaded && race.loaded;
  const [now, setNow] = useState<number | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [pendingUndo, setPendingUndo] = useState<Capture | null>(null);
  const { closed } = useHeatClosed(leagueId, runHeat, remoteHeatClosed);
  const { checkIns } = useCheckIns(leagueId, remoteCheckIns);
  // A League that doesn't use the Call room shows no count at all.
  const checkedIn =
    checkIns.length === 0
      ? null
      : checkIns.filter(
          (c) =>
            c.runHeat === runHeat && rosterAthleteNos.includes(c.athleteNo),
        ).length;

  const { finished, overRoster, locked, frozenElapsedMs } = captureScreenState({
    captures,
    rosterSize,
    closedAt: closed.closedAt,
    startedAtMs,
  });

  // Clock tick, only while a heat is running — drives the live elapsed
  // display via Date.now(), the same wall clock the anchor is stored in.
  // Not used for the captured time itself (that's computed fresh at press
  // time, see recordCapture), just the on-screen ticker. A closed heat's
  // clock is frozen at its close, so it doesn't tick.
  useEffect(() => {
    if (startedAtMs === null || locked) return;
    const interval = setInterval(() => setNow(Date.now()), 47);
    return () => clearInterval(interval);
  }, [startedAtMs, locked]);

  const activeSeqs = captures.filter((c) => !c.voided).map((c) => c.seq);
  const allCaptures = [...captures]
    .filter((c) => !c.voided)
    .sort((a, b) => b.seq - a.seq);
  const lastThree = allCaptures.slice(0, 3);
  const mostRecent = allCaptures[0];

  // Until the first tick after a start, `now` may still be from before it,
  // so the ticker shows zero rather than a negative time.
  const liveElapsed =
    startedAtMs === null || locked || now === null
      ? null
      : formatElapsed(Math.max(0, now - startedAtMs));
  const clock =
    frozenElapsedMs !== null
      ? formatElapsed(frozenElapsedMs)
      : locked
        ? "—"
        : (liveElapsed ?? "00:00.00");

  async function handleStart() {
    if (locked) return;
    await heatStart.start(new Date().toISOString());
  }

  async function handleResetStart() {
    // Belt-and-braces alongside the disabled Reset button: never clear a
    // clock that recorded finishes are still measured against — bad data
    // otherwise (the operator must undo captures first, this isn't a
    // reachable UI path but the invariant should hold regardless).
    if (!loaded || allCaptures.length > 0 || locked) return;
    setConfirmingReset(false);
    await heatStart.reset();
  }

  async function recordCapture(isPlaceholder: boolean) {
    if (startedAtMs === null || locked) return;
    // Only ever runs from a button press, never during render.
    // eslint-disable-next-line react-hooks/purity
    const elapsedMs = Date.now() - startedAtMs;
    navigator.vibrate?.(30);
    await race.record({
      elapsed_time: formatElapsed(elapsedMs),
      is_placeholder: isPlaceholder,
    });
  }

  async function handleFinish() {
    await recordCapture(false);
  }

  async function handleMissedOne() {
    await recordCapture(true);
  }

  // Only the highest active seq can be undone at a time — voiding a middle
  // press while later ones stay active would break the contiguous counter.
  // Mirrors position-capture's single-step undo.
  async function handleUndoTop(capture: Capture) {
    if (locked) return;
    await race.voidCapture(capture.id, "operator undo");
    setPendingUndo(null);
    toast.success("Capture undone");
  }

  return (
    <div className="flex flex-col items-center gap-8">
      <HeatBanner runHeat={runHeat} closed={locked} />

      <div className="text-center">
        <p className="text-sm text-muted-foreground">
          {locked ? "Closed" : startedAtMs === null ? "Not started" : "Elapsed"}
        </p>
        <p className="text-6xl font-bold tabular-nums">{clock}</p>
        <FinishedCount
          finished={finished}
          rosterSize={rosterSize}
          overRoster={overRoster}
          className="mt-2"
        />
        <UnsentCount />
        {checkedIn !== null && (
          <CheckedInCount checkedIn={checkedIn} rosterSize={rosterSize} />
        )}
      </div>

      {locked && <HeatClosedNotice />}

      {startedAtMs === null ? (
        <Button
          size="lg"
          className="h-24 w-full max-w-sm text-2xl"
          onClick={() => void handleStart()}
          disabled={!loaded || locked}
          suppressHydrationWarning
        >
          Start heat
        </Button>
      ) : (
        <div className="flex w-full max-w-sm flex-col gap-2">
          <Button
            size="lg"
            className="h-32 text-3xl"
            onClick={() => void handleFinish()}
            disabled={locked}
            suppressHydrationWarning
          >
            Record finish
          </Button>
          <div className="flex gap-2">
            <Button
              size="lg"
              variant="outline"
              className="h-12 flex-1 text-base"
              onClick={() => void handleMissedOne()}
              disabled={locked}
              suppressHydrationWarning
            >
              Missed finish
            </Button>
            <Button
              size="lg"
              variant="destructive"
              className="h-12 w-12 shrink-0 p-0 text-sm"
              onClick={() => setConfirmingReset(true)}
              disabled={!loaded || allCaptures.length > 0 || locked}
              title={
                allCaptures.length > 0
                  ? "Undo all recorded finishes before resetting the clock"
                  : undefined
              }
              suppressHydrationWarning
            >
              Reset
            </Button>
          </div>
          {allCaptures.length > 0 && !locked && (
            <p className="text-center text-xs text-muted-foreground">
              Undo all recorded finishes before resetting the clock.
            </p>
          )}
        </div>
      )}

      <div className="w-full max-w-sm">
        <p className="mb-2 text-sm font-medium text-muted-foreground">
          Last three
        </p>
        <ul className="flex flex-col gap-1">
          {lastThree.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between rounded-md border border-input px-3 py-2 text-sm"
            >
              <span className="tabular-nums">
                #{c.seq} {c.elapsed_time}
                {c.is_placeholder && " (missed finish)"}
              </span>
              {c.id === mostRecent?.id && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setPendingUndo(c)}
                  disabled={locked}
                >
                  Undo
                </Button>
              )}
            </li>
          ))}
          {lastThree.length === 0 && (
            <li className="text-sm text-muted-foreground">
              No times recorded yet.
            </li>
          )}
        </ul>
      </div>

      <OperatorNotes
        leagueId={leagueId}
        runHeat={runHeat}
        screen="timer"
        anchor={noteAnchor(activeSeqs)}
      />

      <Dialog open={confirmingReset} onOpenChange={setConfirmingReset}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset heat start?</DialogTitle>
            <DialogDescription>
              This clears the heat&rsquo;s start time. Use this if Start heat
              was pressed by accident.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmingReset(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleResetStart()}
              disabled={locked}
            >
              Reset
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingUndo !== null}
        onOpenChange={(open) => {
          if (!open) setPendingUndo(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Undo this capture?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingUndo && (
                <>
                  #{pendingUndo.seq} {pendingUndo.elapsed_time}
                  {pendingUndo.is_placeholder && " (missed finish)"} will be
                  voided.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => pendingUndo && void handleUndoTop(pendingUndo)}
              disabled={locked}
            >
              Undo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <HeatContextBar
        league={league}
        mode="timer"
        modes={modes}
        runHeat={runHeat}
        heats={heats}
      />
    </div>
  );
}
