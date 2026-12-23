import { cookies } from "next/headers";

import { AppNavigation } from "@/components/app-navigation";
import { createClient } from "@/lib/supabase/server";
import {
  ASSOCIATION_COOKIE,
  rememberedAssociationId,
  resolveLanding,
} from "@/lib/associations/landing";
import { leagueToday } from "@/lib/leagues/today";

/** Loads what the fixed navigation lists, for the signed-in user. */
export async function AppHeader() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub ?? "";
  const email = claims?.claims.email;

  const [
    { data: memberships, error: membershipsError },
    { data: leagues, error: leaguesError },
    { data: team, error: teamError },
    cookieStore,
  ] = await Promise.all([
    supabase
      .from("association_member")
      .select("is_admin, association(id, name)")
      .eq("user_id", userId),
    supabase.from("league").select("id, name, league_date, association_id"),
    supabase
      .from("league_team_member")
      .select("league_id, role")
      .eq("user_id", userId)
      .is("ended_at", null),
    cookies(),
  ]);
  if (membershipsError) throw new Error(membershipsError.message);
  if (leaguesError) throw new Error(leaguesError.message);
  if (teamError) throw new Error(teamError.message);

  const associations = (memberships ?? [])
    .map((m) => ({
      id: m.association.id,
      name: m.association.name,
      isAdmin: m.is_admin,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // The remembered Association, or a Member's only one.
  const landing = resolveLanding(
    associations.map((a) => a.id),
    rememberedAssociationId(cookieStore.get(ASSOCIATION_COOKIE)?.value),
  );

  return (
    <AppNavigation
      associations={associations}
      leagues={(leagues ?? []).map((l) => ({
        id: l.id,
        name: l.name,
        leagueDate: l.league_date,
        associationId: l.association_id,
      }))}
      team={(team ?? []).map((t) => ({ leagueId: t.league_id, role: t.role }))}
      remembered={landing === "picker" ? null : landing}
      today={leagueToday()}
      email={typeof email === "string" ? email : null}
    />
  );
}
