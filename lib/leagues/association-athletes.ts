import type { createClient } from "@/lib/supabase/server";
import type { AssociationAthlete } from "@/lib/leagues/late-entry";

/** An athlete of the Association as stored, without their latest age category. */
export type StoredAthlete = Omit<AssociationAthlete, "latestAgeCategoryCode">;

// The API returns at most max_rows (1000) rows a request, and an
// Association's athletes outgrow that over the seasons, so read them a page
// at a time rather than silently treating the rest as unknown.
const ATHLETE_PAGE = 1000;

/** Every athlete of the Association, by Athlete number. */
export async function loadAssociationAthletes(
  supabase: Awaited<ReturnType<typeof createClient>>,
  associationId: number,
): Promise<{ data: StoredAthlete[]; error: { message: string } | null }> {
  const athletes: StoredAthlete[] = [];
  for (let from = 0; ; from += ATHLETE_PAGE) {
    const { data, error } = await supabase
      .from("athlete")
      .select("athlete_no, full_name, gender")
      .eq("association_id", associationId)
      .order("athlete_no")
      .range(from, from + ATHLETE_PAGE - 1);
    if (error) return { data: [], error };
    for (const a of data) {
      athletes.push({
        athleteNo: a.athlete_no,
        fullName: a.full_name,
        gender: a.gender,
      });
    }
    if (data.length < ATHLETE_PAGE) return { data: athletes, error: null };
  }
}
