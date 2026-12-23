"use client";

import { useState, useSyncExternalStore } from "react";

import {
  filterGroups,
  type Gender,
  type ResultsGroup,
  type ShapedAthlete,
} from "@/lib/results/shape";
import { cn } from "@/lib/utils";

const KEY = "results-breakdown";

// localStorage can throw or be empty (private windows, blocked site data), so
// the page renders correctly, with the breakdown on, without it. It stays
// on unless the viewer has turned it off.
function readBreakdown(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

function writeBreakdown(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {}
}

// The choice is kept in memory too, so the switch still works when
// localStorage doesn't.
let breakdownChoice: boolean | undefined;
const breakdownListeners = new Set<() => void>();

function subscribeBreakdown(listener: () => void) {
  breakdownListeners.add(listener);
  return () => {
    breakdownListeners.delete(listener);
  };
}

function getBreakdown() {
  return (breakdownChoice ??= readBreakdown());
}

function setBreakdown(on: boolean) {
  breakdownChoice = on;
  writeBreakdown(on);
  breakdownListeners.forEach((listener) => listener());
}

const points = (value: number | null) =>
  value === null ? "—" : value.toFixed(2);

const GENDERS: { value: Gender; label: string }[] = [
  { value: "F", label: "Girls/Ladies" },
  { value: "M", label: "Boys/Men" },
];

const chip = "shrink-0 rounded-full border px-3 py-1 text-sm whitespace-nowrap";
const chipActive = "border-primary bg-primary text-primary-foreground";

/**
 * The gender and age category switches and the results under them. All the
 * shaped groups arrive once, so switching is a local state change with no
 * server round trip, and the page itself stays the same for every viewer.
 */
export function ResultsView({ groups: all }: { groups: ResultsGroup[] }) {
  const [gender, setGender] = useState<Gender>("F");
  const [age, setAge] = useState<string | undefined>();
  // The server renders it on, and the stored choice is read after hydration,
  // so the server and first client render agree.
  const breakdown = useSyncExternalStore(
    subscribeBreakdown,
    getBreakdown,
    () => true,
  );

  const ageCategories = filterGroups(all, { gender }).filter(
    (g) => g.age_category_code !== null,
  );
  // An age category this gender has no results for falls back to All.
  const ageCategory = ageCategories.some((g) => g.age_category_code === age)
    ? age
    : undefined;
  const groups = filterGroups(all, { gender, ageCategory });

  return (
    <>
      <div
        role="group"
        aria-label="Gender"
        className="grid grid-cols-2 rounded-md border border-input p-1"
      >
        {GENDERS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setGender(option.value)}
            aria-pressed={option.value === gender}
            className={cn(
              "rounded px-3 py-1.5 text-center text-sm font-medium",
              option.value === gender && chipActive,
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {ageCategories.length > 0 && (
        <div
          role="group"
          aria-label="Age category"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
        >
          <button
            type="button"
            onClick={() => setAge(undefined)}
            aria-pressed={!ageCategory}
            className={cn(chip, !ageCategory && chipActive)}
          >
            All
          </button>
          {ageCategories.map((g) => (
            <button
              key={g.age_category_code}
              type="button"
              onClick={() => setAge(g.age_category_code ?? undefined)}
              aria-pressed={g.age_category_code === ageCategory}
              className={cn(
                chip,
                g.age_category_code === ageCategory && chipActive,
              )}
            >
              {g.age_category_label}
            </button>
          ))}
        </div>
      )}

      {groups.length === 0 ? (
        <p className="text-muted-foreground">
          No results yet. Times appear here as heats are closed.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <label className="flex items-center gap-2 self-end text-sm">
            <input
              type="checkbox"
              checked={breakdown}
              onChange={(e) => {
                setBreakdown(e.target.checked);
              }}
            />
            Show breakdown
          </label>
          {groups.map((group) => (
            <GroupSection
              key={group.title}
              group={group}
              showHeader={!ageCategory}
              breakdown={breakdown}
            />
          ))}
        </div>
      )}
    </>
  );
}

function GroupSection({
  group,
  showHeader,
  breakdown,
}: {
  group: ResultsGroup;
  showHeader: boolean;
  breakdown: boolean;
}) {
  const athletes = [...group.ranked, ...group.unranked];
  return (
    <section>
      {showHeader && (
        <h2 className="sticky top-0 z-10 flex items-baseline justify-between bg-background px-1 py-1.5 text-sm font-semibold">
          <span>{group.age_category_label ?? "Unclassified"}</span>
          <span className="font-normal text-muted-foreground">
            {athletes.length}
          </span>
        </h2>
      )}
      <ul className="divide-y rounded-md border border-input">
        {athletes.map((athlete, i) => (
          <AthleteRow key={i} athlete={athlete} breakdown={breakdown} />
        ))}
      </ul>
    </section>
  );
}

function AthleteRow({
  athlete,
  breakdown,
}: {
  athlete: ShapedAthlete;
  breakdown: boolean;
}) {
  return (
    <li className="px-3 py-2">
      <div className="flex items-baseline gap-3">
        {athlete.provisional_rank !== null ? (
          <span
            className="w-7 shrink-0 text-xs text-muted-foreground/70 tabular-nums"
            title="Provisional: only one time so far"
            aria-label={`Provisional rank ${athlete.provisional_rank}`}
          >
            *{athlete.provisional_rank}
          </span>
        ) : (
          <span className="w-7 shrink-0 text-sm text-muted-foreground tabular-nums">
            {athlete.rank ?? ""}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{athlete.full_name}</span>
        <span className="font-medium tabular-nums">
          {points(athlete.total_points)}
        </span>
      </div>
      {breakdown && (
        <dl className="mt-0.5 grid grid-cols-[auto_1fr_auto] gap-x-3 pl-10 text-xs text-muted-foreground tabular-nums">
          <dt>Run</dt>
          <dd>{athlete.run_time ?? "—"}</dd>
          <dd>{points(athlete.run_points)}</dd>
          <dt>Swim</dt>
          <dd>{athlete.swim_time ?? "—"}</dd>
          <dd>{points(athlete.swim_points)}</dd>
          {athlete.bonus_points !== null && (
            <>
              <dt>Bonus</dt>
              <dd className="col-start-3">{points(athlete.bonus_points)}</dd>
            </>
          )}
        </dl>
      )}
    </li>
  );
}
