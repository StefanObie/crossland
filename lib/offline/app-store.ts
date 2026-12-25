import { createOfflineStore } from "@/lib/offline/store";
import { createClient } from "@/lib/supabase/client";

/** The app's offline store, which sends to Supabase. */
export const offlineStore = createOfflineStore({
  sendTimes: (captures, options) =>
    createClient().from("time_capture").upsert(captures, options),

  sendPositions: (captures, options) =>
    createClient().from("position_capture").upsert(captures, options),

  // ignoreDuplicates, not a merge: a note the server has is the same note (the
  // same id), and an operator may not update one anyway.
  addNotes: (notes) =>
    createClient()
      .from("operator_note")
      .upsert(notes, { ignoreDuplicates: true }),

  readHeat: ({ league_id, run_heat }) =>
    createClient()
      .from("league_race")
      .select("started_at, device_id, closed_at")
      .eq("league_id", league_id)
      .eq("run_heat", run_heat)
      .maybeSingle(),

  // The same rule protects the Start list as the heats: who is on the League
  // team. A heat that can be started has athletes on it.
  seesLeague: async ({ league_id, run_heat }) => {
    const { data, error } = await createClient()
      .from("entry")
      .select("athlete_no")
      .eq("league_id", league_id)
      .eq("run_heat", run_heat)
      .limit(1);
    return { data: (data?.length ?? 0) > 0, error };
  },

  // A Reset that arrives after the heat was Closed must not delete the close
  // with it (ADR 0001).
  resetHeat: async ({ league_id, run_heat }) => {
    const { data, error } = await createClient()
      .from("league_race")
      .delete()
      .eq("league_id", league_id)
      .eq("run_heat", run_heat)
      .is("closed_at", null)
      .select("run_heat");
    return { deleted: (data?.length ?? 0) > 0, error };
  },

  insertHeat: ({ league_id, run_heat, started_at, device_id }) =>
    createClient()
      .from("league_race")
      .upsert(
        { league_id, run_heat, started_at, device_id },
        { onConflict: "league_id,run_heat", ignoreDuplicates: true },
      ),

  fillHeatStart: ({ league_id, run_heat, started_at, device_id }) =>
    createClient()
      .from("league_race")
      .update({ started_at, device_id })
      .eq("league_id", league_id)
      .eq("run_heat", run_heat)
      .is("started_at", null),
});
