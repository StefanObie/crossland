import { cookies } from "next/headers";

import { AppNavigation } from "@/components/app-navigation";
import { createClient } from "@/lib/supabase/server";
import { ASSOCIATION_COOKIE, resolveLanding } from "@/lib/associations/landing";
import { getMyAssociations } from "@/lib/associations/my-associations";
import { leagueToday } from "@/lib/leagues/today";

/** Loads what the fixed navigation lists, for the signed-in user. */
export async function AppHeader() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub ?? "";
  const email = claims?.claims.email;

  const [
    associations,
    { data: leagues, error: leaguesError },
    { data: team, error: teamError },
    cookieStore,
  ] = await Promise.all([
    getMyAssociations(),
    supabase
      .from("league")
      .select(
        "id, name, league_date, association_id, address_name, organization(address_name, association(address_name))",
      ),
    supabase
      .from("league_team_member")
      .select("league_id, role")
      .eq("user_id", userId)
      .is("ended_at", null),
    cookies(),
  ]);
  if (leaguesError) throw new Error(leaguesError.message);
  if (teamError) throw new Error(teamError.message);

  // The remembered Association, or a Member's only one.
  const remembered = resolveLanding(
    associations.map((a) => a.addressName),
    cookieStore.get(ASSOCIATION_COOKIE)?.value,
  );

  return (
    <AppNavigation
      associations={associations}
      leagues={(leagues ?? []).map((l) => ({
        id: l.id,
        name: l.name,
        leagueDate: l.league_date,
        associationId: l.association_id,
        names: {
          association: l.organization.association.address_name,
          organization: l.organization.address_name,
          league: l.address_name,
        },
      }))}
      team={(team ?? []).map((t) => ({ leagueId: t.league_id, role: t.role }))}
      remembered={remembered}
      today={leagueToday()}
      email={typeof email === "string" ? email : null}
    />
  );
}
