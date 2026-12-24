"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import type { LeagueRole } from "@/lib/access/roles";
import type { TeamChangeResult } from "@/lib/associations/team-rows";
import type { OrganizationRef } from "@/lib/members/actions";

/**
 * Gives a Member a Role on their Organization's Default team, or takes it
 * away. RLS only lets an Admin do either, and the
 * database writes each change to the audit log. Existing Leagues keep their
 * own teams: only Leagues created afterwards start from the new Default
 * team.
 */
export async function setDefaultTeamRole(
  organization: OrganizationRef,
  userId: string,
  role: LeagueRole,
  held: boolean,
): Promise<TeamChangeResult> {
  const supabase = await createClient();

  if (held) {
    const { error } = await supabase
      .from("default_team_member")
      .insert({ organization_id: organization.id, user_id: userId, role });
    // 23505: they already hold it (someone else just gave it), which is
    // what was asked for.
    if (error && error.code !== "23505") {
      return {
        // 23503: they were removed since the page loaded.
        error:
          error.code === "23503"
            ? "Only a Member can be on the Default team. Refresh the page."
            : error.message,
      };
    }
  } else {
    const { error } = await supabase
      .from("default_team_member")
      .delete()
      .eq("organization_id", organization.id)
      .eq("user_id", userId)
      .eq("role", role);
    if (error) return { error: error.message };
  }

  revalidatePath(`/associations/${organization.associationId}`);
  return {};
}

/** Takes every Role a Member holds on the Default team away. */
export async function removeFromDefaultTeam(
  organization: OrganizationRef,
  userId: string,
): Promise<TeamChangeResult> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("default_team_member")
    .delete()
    .eq("organization_id", organization.id)
    .eq("user_id", userId);
  if (error) return { error: error.message };

  revalidatePath(`/associations/${organization.associationId}`);
  return {};
}
