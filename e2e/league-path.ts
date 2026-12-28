import { leagueAddress, type LeagueNames } from "../lib/leagues/address";
import { query } from "./run-sql";

/** The address of a League, made of the names the database gave it. */
export function leaguePath(leagueId: number): string {
  const [names] = query<LeagueNames>(
    `select a.address_name as association, o.address_name as organization, l.address_name as league
     from league l
     join organization o on o.id = l.organization_id
     join association a on a.id = o.association_id
     where l.id = ${leagueId}`,
  );
  return leagueAddress(names);
}
