import { cache } from "react";
import { notFound } from "next/navigation";

import { isAssociationAdmin } from "@/lib/associations/my-associations";
import { createClient } from "@/lib/supabase/server";
import type { LeagueAccess } from "@/lib/access/roles";

/**
 * What the signed-in user holds on a League: whether they're its Admin, and
 * their current Roles on its team. Its Admins are the Organization Admins of
 * the Organization that hosts it and the Association Admins, as
 * private.is_league_admin has it (Role in GLOSSARY.md). Null when they can't
 * see the League at all — not on its team and not an Admin, or no such League.
 * A League that sits under a different Association than the one named is not
 * found (ADR 0004); RLS remains the access boundary. Cached per request, so
 * the layout and page share one lookup.
 */
export const getLeagueAccess = cache(
  async (
    associationId: number,
    leagueId: number,
  ): Promise<LeagueAccess | null> => {
    const supabase = await createClient();
    const { data: claims } = await supabase.auth.getClaims();
    const userId = claims?.claims.sub;
    if (!userId) return null;

    // RLS only shows the League to someone who holds a Role on it.
    const { data: league, error: leagueError } = await supabase
      .from("league")
      .select("association_id, organization_id")
      .eq("id", leagueId)
      .maybeSingle();
    if (leagueError) throw new Error(leagueError.message);
    if (!league) return null;
    if (league.association_id !== associationId) notFound();

    const [
      associationAdmin,
      { data: membership, error: membershipError },
      { data: team, error: teamError },
    ] = await Promise.all([
      isAssociationAdmin(associationId),
      supabase
        .from("organization_member")
        .select("is_admin")
        .eq("organization_id", league.organization_id)
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("league_team_member")
        .select("role")
        .eq("league_id", leagueId)
        .eq("user_id", userId)
        .is("ended_at", null),
    ]);
    if (membershipError) throw new Error(membershipError.message);
    if (teamError) throw new Error(teamError.message);

    return {
      isAdmin: associationAdmin || (membership?.is_admin ?? false),
      roles: (team ?? []).map((entry) => entry.role),
    };
  },
);
