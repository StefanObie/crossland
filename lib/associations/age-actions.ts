"use server";

import { revalidatePath } from "next/cache";

import { getMyAssociations } from "@/lib/associations/my-associations";
import { createClient } from "@/lib/supabase/server";
import {
  reconcileAges,
  type AgeUpdate,
  type ParsedAgeFile,
  type ReconciledAges,
} from "@/lib/import/age-file";
import { publishedResultsChanged } from "@/lib/results/published";

// Keeps each request's list of numbers short, and each result under max_rows.
const LOOKUP_SIZE = 500;

const NOT_ASSOCIATION_ADMIN = "Only an Association Admin can upload ages.";

async function isAssociationAdmin(associationId: number): Promise<boolean> {
  const associations = await getMyAssociations();
  return (
    associations.find((a) => a.id === associationId)?.isAssociationAdmin ??
    false
  );
}

/**
 * The preview of an age file: which rows would save, which wouldn't, and what
 * to follow up on. Only an Association Admin gets one. It writes nothing.
 */
export async function previewAgeUpload(
  associationId: number,
  parsed: ParsedAgeFile,
): Promise<{ error: string } | { preview: ReconciledAges }> {
  if (!(await isAssociationAdmin(associationId))) {
    return { error: NOT_ASSOCIATION_ADMIN };
  }
  const supabase = await createClient();
  const numbers = parsed.rows.map((row) => row.athleteNo);

  const stored = [];
  for (let start = 0; start < numbers.length; start += LOOKUP_SIZE) {
    const athleteNos = numbers.slice(start, start + LOOKUP_SIZE);
    const [athletes, ageCategories] = await Promise.all([
      supabase
        .from("athlete")
        .select("athlete_no, gender")
        .eq("association_id", associationId)
        .in("athlete_no", athleteNos),
      supabase.rpc("latest_age_categories", {
        target_association_id: associationId,
        athlete_nos: athleteNos,
      }),
    ]);
    const error = athletes.error ?? ageCategories.error;
    if (error) return { error: `Failed to check athletes: ${error.message}` };

    const latest = new Map(
      ageCategories.data?.map((g) => [g.athlete_no, g.age_category_code]),
    );
    for (const athlete of athletes.data ?? []) {
      stored.push({
        athleteNo: athlete.athlete_no,
        gender: athlete.gender,
        latestAgeCategoryCode: latest.get(athlete.athlete_no) ?? null,
      });
    }
  }

  return { preview: reconcileAges(parsed, stored) };
}

/**
 * Saves a confirmed preview, then refreshes the published results of the
 * Association's Leagues and its pages, since Points in every League use these
 * birth years. The ages stay saved if the Leagues can't be listed.
 */
export async function saveAgeUpload(
  associationId: number,
  yearTaken: number,
  updates: AgeUpdate[],
): Promise<{ error: string } | { updated: number }> {
  if (!(await isAssociationAdmin(associationId))) {
    return { error: NOT_ASSOCIATION_ADMIN };
  }
  const supabase = await createClient();
  const { data: updated, error } = await supabase.rpc("save_athlete_ages", {
    target_association_id: associationId,
    year_taken: yearTaken,
    ages: updates.map((update) => ({
      athlete_no: update.athleteNo,
      birth_year: update.birthYear,
    })),
  });
  if (error) return { error: error.message };

  const { data: leagues, error: leaguesError } = await supabase
    .from("league")
    .select("id")
    .eq("association_id", associationId);
  if (leaguesError) console.error("age upload: list leagues", leaguesError);
  publishedResultsChanged(...(leagues ?? []).map(({ id }) => id));
  revalidatePath(`/associations/${associationId}`, "layout");

  return { updated };
}
