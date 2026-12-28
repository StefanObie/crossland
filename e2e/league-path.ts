import { query } from "./run-sql";

/** The address of a League, made of the names the database gave it. */
export function leaguePath(leagueId: number): string {
  const [{ path }] = query<{ path: string }>(
    `select '/' || a.address_name || '/org/' || o.address_name || '/leagues/' || l.address_name as path
     from league l
     join organization o on o.id = l.organization_id
     join association a on a.id = o.association_id
     where l.id = ${leagueId}`,
  );
  return path;
}
