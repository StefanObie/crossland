"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { leagueAddress, type LeagueRef } from "@/lib/leagues/address";
import type { ParsedEntryRow } from "@/lib/import/entry-row";
import { genderText, parseAgeCategory } from "@/lib/import/age-category";
import { storedDifferences } from "@/lib/import/stored-differences";
import { loadAssociationAthletes } from "@/lib/leagues/association-athletes";
import {
  alreadyOnStartListMessage,
  decideLateEntry,
  parseLateEntryAge,
  parseLateEntryName,
  type LateEntryDecision,
} from "@/lib/leagues/late-entry";
import { publishedResultsChanged } from "@/lib/results/published";
import { defaultSlug } from "@/lib/results/slug";
import { isPoolLength } from "@/lib/results/points";
import { leagueToday } from "@/lib/leagues/today";

export interface CreateLeagueState {
  error?: string;
}

export async function createLeague(
  _prevState: CreateLeagueState,
  formData: FormData,
): Promise<CreateLeagueState> {
  const name = String(formData.get("name") ?? "").trim();
  const leagueDate = String(formData.get("leagueDate") ?? "").trim();
  const season = Number(formData.get("season"));
  const associationId = Number(formData.get("associationId"));
  const poolLength = Number(formData.get("poolLength"));

  if (!Number.isInteger(associationId) || associationId <= 0) {
    return { error: "Choose an association." };
  }
  if (!name || !leagueDate || !Number.isInteger(season)) {
    return { error: "Name, date, and season are all required." };
  }
  if (!isPoolLength(poolLength)) {
    return { error: "Choose a pool length of 25 m or 50 m." };
  }

  const supabase = await createClient();
  // Its name starts the address. None is visible to someone who isn't a Member
  // of the association.
  const { data: organization, error: organizationError } = await supabase
    .from("organization")
    .select("name")
    .eq("association_id", associationId)
    .limit(1)
    .maybeSingle();
  if (organizationError) return { error: organizationError.message };
  if (!organization) return { error: "Choose an association." };

  // New Leagues are Public, with the Organization and League names as their
  // slug. If another League has it, the unique constraint refuses the
  // insert and the next attempt adds a counter.
  let data: { id: number } | null = null;
  let slug = "";
  let lastError: string | undefined;
  for (let attempt = 1; attempt <= 25 && !data; attempt++) {
    slug = defaultSlug(organization.name, name, attempt);
    const result = await supabase
      .from("league")
      // RLS only lets an Admin of the association insert this. The database
      // gives it the association's only Organization, and refuses it when
      // there are more (private.choose_league_organization).
      .insert({
        name,
        league_date: leagueDate,
        season,
        association_id: associationId,
        visibility: "public",
        results_slug: slug,
        pool_length_m: poolLength,
      })
      .select("id")
      .single();
    if (result.error?.code === "23505") continue;
    if (result.error) {
      lastError = result.error.message;
      break;
    }
    data = result.data;
  }

  if (!data) {
    return { error: lastError ?? "Failed to create league." };
  }

  // A guess at its slug may have been cached as not-found.
  publishedResultsChanged(data.id);
  revalidatePath(`/associations/${associationId}`);
  redirect(leagueAddress({ associationId, leagueId: data.id }, "start-list"));
}

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Athletes belong to the league's association (ADR 0002), so athlete
 * writes and lookups need it. Null when the league isn't visible to the
 * user.
 */
async function leagueAssociationId(
  supabase: ServerClient,
  leagueId: number,
): Promise<number | null> {
  const { data, error } = await supabase
    .from("league")
    .select("association_id")
    .eq("id", leagueId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.association_id ?? null;
}

export type SaveStartListState =
  | { fatalError: string }
  | {
      /** Where the file differs from a stored athlete, a line for each. */
      differences: string[];
    };

/**
 * Saves rows already parsed client-side (see components/leagues/start-list.tsx)
 * to the league's start list. Entries are upserted by athlete number, and
 * nothing is deleted, so Late entries that aren't in the file stay in place.
 * Athletes are only ever added: a stored one keeps their name and gender
 * (ADR 0002), and the Official is told where the file differs.
 */
export async function saveStartList(
  league: LeagueRef,
  parsed: ParsedEntryRow[],
): Promise<SaveStartListState> {
  const { leagueId } = league;
  if (parsed.length === 0) {
    return { fatalError: "No rows to save." };
  }

  // Refused before anything is saved: the first of the two names would be
  // stored, and an import can't correct it afterwards.
  const athleteNos = new Set<number>();
  for (const { row } of parsed) {
    if (athleteNos.has(row.athleteNo)) {
      return {
        fatalError: `Athlete number ${row.athleteNo} is in the file more than once. Nothing was saved.`,
      };
    }
    athleteNos.add(row.athleteNo);
  }

  const supabase = await createClient();
  const associationId = await leagueAssociationId(supabase, leagueId);
  if (associationId === null) {
    return { fatalError: "League not found." };
  }

  const athletes = parsed.map((p) => ({
    association_id: associationId,
    athlete_no: p.row.athleteNo,
    first_name: p.firstName,
    last_name: p.lastName,
    gender: p.gender,
  }));
  const { error: athleteError } = await supabase
    .from("athlete")
    .upsert(athletes, { ignoreDuplicates: true });
  if (athleteError) {
    return { fatalError: `Failed to save athletes: ${athleteError.message}` };
  }

  const { data: stored, error: storedError } = await loadAssociationAthletes(
    supabase,
    associationId,
  );
  if (storedError) {
    return { fatalError: `Failed to check athletes: ${storedError.message}` };
  }

  const entries = parsed.map((p) => ({
    league_id: leagueId,
    athlete_no: p.row.athleteNo,
    run_heat: p.row.runHeat,
    swim_heat: p.row.swimHeat,
    swim_lane: p.row.swimLane,
    age_category_code: p.ageCategoryCode,
  }));
  const { error: entryError } = await supabase
    .from("entry")
    .upsert(entries, { onConflict: "league_id,athlete_no" });
  if (entryError) {
    return { fatalError: `Failed to save entries: ${entryError.message}` };
  }

  publishedResultsChanged(leagueId);
  revalidatePath(leagueAddress(league, "start-list"));
  return { differences: storedDifferences(parsed, stored) };
}

export type AthleteAgeLookup =
  | { fullName: string; age: number | null }
  | { error: string };

/**
 * Looks up an Athlete number while the Official types it into the Correct age
 * dialog, so they can see who they're correcting and the age on record.
 */
export async function lookUpAthleteAge(
  league: LeagueRef,
  athleteNo: number,
): Promise<AthleteAgeLookup> {
  if (!Number.isInteger(athleteNo) || athleteNo <= 0) {
    return { error: "Athlete number must be a positive whole number." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("athlete")
    .select("full_name, birth_year")
    .eq("association_id", league.associationId)
    .eq("athlete_no", athleteNo)
    .maybeSingle();
  if (error)
    return { error: `Failed to check athlete number: ${error.message}` };
  if (!data) {
    return {
      error: `Athlete ${athleteNo} is not an athlete of this association`,
    };
  }
  const thisYear = Number(leagueToday().slice(0, 4));
  return {
    fullName: data.full_name,
    age: data.birth_year === null ? null : thisYear - data.birth_year,
  };
}

export interface CorrectAthleteAgeState {
  error?: string;
  saved?: boolean;
}

/**
 * Corrects one athlete's age. correct_athlete_age checks the Role and the
 * range, stores the birth year and writes the audit row, then says which
 * Leagues' published results the new bonus changes.
 */
export async function correctAthleteAge(
  league: LeagueRef,
  _prevState: CorrectAthleteAgeState,
  formData: FormData,
): Promise<CorrectAthleteAgeState> {
  const athleteNo = Number(formData.get("athleteNo"));
  const age = Number(formData.get("age"));

  if (!Number.isInteger(athleteNo) || athleteNo <= 0) {
    return { error: "Athlete number must be a positive whole number." };
  }
  if (!Number.isInteger(age)) {
    return { error: "Age must be a whole number." };
  }

  const supabase = await createClient();
  const { data: leagueIds, error } = await supabase.rpc("correct_athlete_age", {
    target_association_id: league.associationId,
    target_athlete_no: athleteNo,
    age,
  });
  if (error) {
    return {
      error:
        error.code === "42501"
          ? "Only an Official of the association can correct an age."
          : error.message,
    };
  }

  publishedResultsChanged(...leagueIds);
  return { saved: true };
}

export type LateEntryLookup =
  | { decision: LateEntryDecision; hasBirthYear: boolean }
  | { error: string };

/**
 * What adding this Athlete number as a Late entry means, read fresh from the
 * database: the athlete, their latest age category in the Association, whether
 * they already have a birth year, and whether they are already on this
 * League's Start list.
 */
async function loadLateEntryDecision(
  supabase: ServerClient,
  associationId: number,
  leagueId: number,
  athleteNo: number,
): Promise<LateEntryLookup> {
  const [
    { data: athletes, error: athleteError },
    { data: ageCategories, error: ageCategoryError },
    { data: places, error: placeError },
  ] = await Promise.all([
    supabase
      .from("athlete")
      .select("athlete_no, full_name, gender, birth_year")
      .eq("association_id", associationId)
      .eq("athlete_no", athleteNo),
    supabase.rpc("latest_age_categories", {
      target_association_id: associationId,
      athlete_nos: [athleteNo],
    }),
    supabase
      .from("entry")
      .select("athlete_no, run_heat")
      .eq("league_id", leagueId)
      .eq("athlete_no", athleteNo),
  ]);
  const error = athleteError ?? ageCategoryError ?? placeError;
  if (error) {
    return { error: `Failed to check athlete number: ${error.message}` };
  }

  const latest = new Map(
    (ageCategories ?? []).map((g) => [g.athlete_no, g.age_category_code]),
  );
  return {
    decision: decideLateEntry(
      athleteNo,
      (athletes ?? []).map((a) => ({
        athleteNo: a.athlete_no,
        fullName: a.full_name,
        gender: a.gender,
        latestAgeCategoryCode: latest.get(a.athlete_no) ?? null,
      })),
      (places ?? []).map((p) => ({
        athleteNo: p.athlete_no,
        runHeat: p.run_heat,
      })),
    ),
    hasBirthYear: (athletes ?? []).some((a) => a.birth_year !== null),
  };
}

/**
 * Looks up an Athlete number while the Official types it into the Late entry
 * dialog, so a known athlete's name, gender and age category can be filled in.
 */
export async function lookUpLateEntry(
  league: LeagueRef,
  athleteNo: number,
): Promise<LateEntryLookup> {
  if (!Number.isInteger(athleteNo) || athleteNo <= 0) {
    return { error: "Athlete number must be a positive whole number." };
  }
  const supabase = await createClient();
  const associationId = await leagueAssociationId(supabase, league.leagueId);
  if (associationId === null) return { error: "League not found." };
  return loadLateEntryDecision(
    supabase,
    associationId,
    league.leagueId,
    athleteNo,
  );
}

export interface AddLateEntryState {
  error?: string;
  saved?: boolean;
}

/** A positive whole number, null for an empty field, or NaN for anything else. */
function optionalPositiveInt(value: FormDataEntryValue | null): number | null {
  const text = String(value ?? "").trim();
  if (text === "") return null;
  const n = Number(text);
  return Number.isInteger(n) && n > 0 ? n : NaN;
}

/**
 * Adds a Late entry: an athlete of the Association added to this League's
 * Start list after the import, whether new or one who has raced for it
 * before. A known athlete keeps their stored name and gender. The swim slot
 * may stay empty. The entry is inserted, never upserted, so an athlete
 * already on the Start list is refused rather than moved between heats. An age,
 * if given, is saved once the athlete is entered; set_late_entry_age leaves an
 * existing birth year alone and says which Leagues' published results changed.
 */
export async function addLateEntry(
  league: LeagueRef,
  _prevState: AddLateEntryState,
  formData: FormData,
): Promise<AddLateEntryState> {
  const { leagueId } = league;
  const athleteNo = Number(formData.get("athleteNo"));
  const ageCategoryLabel = String(
    formData.get("ageCategoryLabel") ?? "",
  ).trim();
  const runHeat = Number(formData.get("runHeat"));
  const swimHeat = optionalPositiveInt(formData.get("swimHeat"));
  const swimLane = optionalPositiveInt(formData.get("swimLane"));
  const parsedAge = parseLateEntryAge(formData.get("age"));

  if (!Number.isInteger(athleteNo) || athleteNo <= 0) {
    return { error: "Athlete number must be a positive whole number." };
  }
  const ageCategory = parseAgeCategory(ageCategoryLabel);
  if (!ageCategory) {
    return { error: "Choose an age category." };
  }
  if ("error" in parsedAge) return parsedAge;
  if (!Number.isInteger(runHeat) || runHeat <= 0) {
    return { error: "Run heat must be a positive whole number." };
  }
  if (Number.isNaN(swimHeat) || Number.isNaN(swimLane)) {
    return { error: "Swim heat and lane must be positive whole numbers." };
  }
  if ((swimHeat === null) !== (swimLane === null)) {
    return { error: "Give both a swim heat and a swim lane, or neither." };
  }

  const supabase = await createClient();
  const associationId = await leagueAssociationId(supabase, leagueId);
  if (associationId === null) {
    return { error: "League not found." };
  }

  const lookup = await loadLateEntryDecision(
    supabase,
    associationId,
    leagueId,
    athleteNo,
  );
  if ("error" in lookup) return lookup;
  const { decision } = lookup;

  if (decision.kind === "already-on-start-list") {
    return { error: alreadyOnStartListMessage(athleteNo, decision.runHeat) };
  }
  if (decision.kind === "existing-athlete") {
    if (decision.gender !== ageCategory.gender) {
      return {
        error: `${decision.fullName} is stored as ${genderText(decision.gender)}. Choose a matching age category.`,
      };
    }
  } else {
    const name = parseLateEntryName(
      formData.get("firstName"),
      formData.get("lastName"),
    );
    if ("error" in name) return name;
    const { error: athleteError } = await supabase.from("athlete").insert({
      association_id: associationId,
      athlete_no: athleteNo,
      first_name: name.firstName,
      last_name: name.lastName,
      gender: ageCategory.gender,
    });
    if (athleteError) {
      return { error: `Failed to save athlete: ${athleteError.message}` };
    }
  }

  const { error: entryError } = await supabase.from("entry").insert({
    league_id: leagueId,
    athlete_no: athleteNo,
    run_heat: runHeat,
    swim_heat: swimHeat,
    swim_lane: swimLane,
    age_category_code: ageCategory.code,
  });
  if (entryError?.code === "23505") {
    // Someone else added them in the meantime.
    const { data, error: lookupError } = await supabase
      .from("entry")
      .select("run_heat")
      .eq("league_id", leagueId)
      .eq("athlete_no", athleteNo)
      .maybeSingle();
    if (lookupError) return { error: lookupError.message };
    if (data)
      return { error: alreadyOnStartListMessage(athleteNo, data.run_heat) };
  }
  if (entryError) {
    return { error: `Failed to save entry: ${entryError.message}` };
  }

  publishedResultsChanged(leagueId);
  revalidatePath(leagueAddress(league, "start-list"));

  if (parsedAge.age !== null) {
    const { data: leagueIds, error: ageError } = await supabase.rpc(
      "set_late_entry_age",
      {
        target_league_id: leagueId,
        target_athlete_no: athleteNo,
        age: parsedAge.age,
      },
    );
    if (ageError) {
      return {
        error: `#${athleteNo} is on the Start list, but their age wasn't saved (${ageError.message}). Use Correct age to add it.`,
      };
    }
    publishedResultsChanged(...leagueIds);
  }

  return { saved: true };
}

/**
 * Each athlete's age category from their latest entry in the League's
 * Association, by Athlete number, so Reconcile can suggest one for the Late
 * entries its save creates.
 */
export async function loadLatestAgeCategories(
  league: LeagueRef,
  athleteNos: number[],
): Promise<{ ageCategories: Record<number, string> } | { error: string }> {
  const supabase = await createClient();
  const associationId = await leagueAssociationId(supabase, league.leagueId);
  if (associationId === null) return { error: "League not found." };
  const { data, error } = await supabase.rpc("latest_age_categories", {
    target_association_id: associationId,
    athlete_nos: athleteNos,
  });
  if (error)
    return { error: `Failed to read age categories: ${error.message}` };
  return {
    ageCategories: Object.fromEntries(
      data.map((g) => [g.athlete_no, g.age_category_code]),
    ),
  };
}

export interface ConfirmedLateEntry {
  athleteNo: number;
  ageCategoryLabel: string;
}

/**
 * Adds the Late entries an Official confirmed while saving a heat in
 * Reconcile: athletes of the Association who ran in this heat but aren't on
 * the Start list. They get no swim slot. One already entered in this heat
 * (an earlier save that failed later on) is left as it is; one entered in
 * another heat is refused rather than moved.
 */
export async function addReconcileLateEntries(
  league: LeagueRef,
  runHeat: number,
  confirmed: ConfirmedLateEntry[],
): Promise<{ error?: string }> {
  const { leagueId } = league;
  if (!Number.isInteger(runHeat) || runHeat <= 0) {
    return { error: "Run heat must be a positive whole number." };
  }
  if (confirmed.length === 0) return {};

  const supabase = await createClient();
  const associationId = await leagueAssociationId(supabase, leagueId);
  if (associationId === null) return { error: "League not found." };

  const athleteNos = confirmed.map((c) => c.athleteNo);
  const [
    { data: athletes, error: athleteError },
    { data: places, error: placeError },
  ] = await Promise.all([
    supabase
      .from("athlete")
      .select("athlete_no, full_name, gender")
      .eq("association_id", associationId)
      .in("athlete_no", athleteNos),
    supabase
      .from("entry")
      .select("athlete_no, run_heat")
      .eq("league_id", leagueId)
      .in("athlete_no", athleteNos),
  ]);
  const error = athleteError ?? placeError;
  if (error) return { error: `Failed to check athletes: ${error.message}` };

  const associationAthletes = (athletes ?? []).map((a) => ({
    athleteNo: a.athlete_no,
    fullName: a.full_name,
    gender: a.gender,
    latestAgeCategoryCode: null,
  }));
  const startList = (places ?? []).map((p) => ({
    athleteNo: p.athlete_no,
    runHeat: p.run_heat,
  }));

  const entries = [];
  for (const { athleteNo, ageCategoryLabel } of confirmed) {
    const decision = decideLateEntry(athleteNo, associationAthletes, startList);
    if (decision.kind === "already-on-start-list") {
      if (decision.runHeat === runHeat) continue;
      return { error: alreadyOnStartListMessage(athleteNo, decision.runHeat) };
    }
    if (decision.kind === "new-athlete") {
      return { error: `#${athleteNo} is not an athlete of the Association.` };
    }
    const ageCategory = parseAgeCategory(ageCategoryLabel);
    if (!ageCategory)
      return { error: `Choose an age category for #${athleteNo}.` };
    if (ageCategory.gender !== decision.gender) {
      return {
        error: `${decision.fullName} is stored as ${genderText(decision.gender)}. Choose a matching age category.`,
      };
    }
    entries.push({
      league_id: leagueId,
      athlete_no: athleteNo,
      run_heat: runHeat,
      swim_heat: null,
      swim_lane: null,
      age_category_code: ageCategory.code,
    });
  }

  if (entries.length > 0) {
    const { error: entryError } = await supabase.from("entry").insert(entries);
    if (entryError) {
      return {
        error:
          entryError.code === "23505"
            ? "Someone else changed the Start list meanwhile. Refresh and save again."
            : `Failed to save Late entries: ${entryError.message}`,
      };
    }
    publishedResultsChanged(leagueId);
  }

  revalidatePath(leagueAddress(league, "start-list"));
  return {};
}

/**
 * Adds an athlete of the Association who isn't on the Start list as a Late
 * entry in the heat being called, and checks them in there, for a Caller in
 * the Call room. public.check_in_late_entry does both and is the only entry
 * write a Caller may make.
 */
export async function checkInLateEntry(
  league: LeagueRef,
  runHeat: number,
  athleteNo: number,
): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("check_in_late_entry", {
    target_league_id: league.leagueId,
    target_athlete_no: athleteNo,
    target_run_heat: runHeat,
  });
  if (error) return { error: error.message };
  publishedResultsChanged(league.leagueId);
  revalidatePath(leagueAddress(league, "start-list"));
  return {};
}
