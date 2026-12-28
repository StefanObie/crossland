"use server";

import { revalidatePath } from "next/cache";

import { OPEN_HEAT, type HeatClosed } from "@/lib/capture/heat-closed";
import { parseAgeCategory } from "@/lib/import/age-category";
import { leagueAddress, type LeagueRef } from "@/lib/leagues/address";
import type { ReconciliationPayloadRow } from "@/lib/reconcile/reconciliation";
import { publishedResultsChanged } from "@/lib/results/published";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

// Saving and reopening a heat change what the League publishes, so they run on
// the server, which refreshes the public results itself (#90): a phone that
// loses its signal right after saving can't leave them old.

export interface ConfirmedLateEntry {
  athleteNo: number;
  ageCategoryLabel: string;
}

/**
 * Saves a heat's Reconciliation and closes it, adding the Late entries the
 * Official confirmed. public.save_reconciliation does all of it in one
 * transaction, or none of it, and checks who may.
 */
export async function saveReconciliation(
  league: LeagueRef,
  runHeat: number,
  rows: ReconciliationPayloadRow[],
  confirmed: ConfirmedLateEntry[],
): Promise<{ closed: HeatClosed } | { error: string }> {
  const lateEntries = [];
  for (const { athleteNo, ageCategoryLabel } of confirmed) {
    const ageCategory = parseAgeCategory(ageCategoryLabel);
    if (!ageCategory) {
      return { error: `Choose an age category for #${athleteNo}.` };
    }
    lateEntries.push({
      athlete_no: athleteNo,
      age_category_code: ageCategory.code,
      age_category_gender: ageCategory.gender,
    });
  }

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const { data: closedAt, error } = await supabase.rpc("save_reconciliation", {
    target_league_id: league.leagueId,
    target_run_heat: runHeat,
    reconciliation: rows as unknown as Json,
    late_entries: lateEntries,
  });
  if (error) return { error: error.message };

  publishedResultsChanged(league.leagueId);
  if (lateEntries.length > 0) {
    revalidatePath(leagueAddress(league.names, "start-list"));
  }
  return { closed: { closedAt, closedBy: claims?.claims.email ?? "unknown" } };
}

/**
 * Reopens a Closed heat. public.reopen_heat clears the close and audits the
 * reason together, or neither (ADR 0001), and checks who may.
 */
export async function reopenHeat(
  leagueId: number,
  runHeat: number,
  reason: string,
): Promise<{ closed: HeatClosed } | { error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_heat", {
    target_league_id: leagueId,
    target_run_heat: runHeat,
    reason,
  });
  if (error) return { error: error.message };

  publishedResultsChanged(leagueId);
  return { closed: OPEN_HEAT };
}
