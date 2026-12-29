import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { safeNextPath } from "@/lib/auth/next-path";
import { isAssociationAdmin } from "@/lib/associations/my-associations";
import {
  ASKED_PATH_HEADER,
  forwardedPath,
  leagueAddress,
  leagueDateIn,
  organizationAddress,
  type LeagueIds,
  type LeagueNames,
  type LeagueRef,
  type OrganizationNames,
} from "@/lib/leagues/address";
import { createClient } from "@/lib/supabase/server";
import type { LeagueAccess } from "@/lib/access/roles";

interface FoundOrganization {
  id: number;
  name: string;
  association_id: number;
  /** What it and its Association are called now, which isn't what the address
   * calls them when that is an old one. */
  names: OrganizationNames;
}

/** What a League's pages need to know about it before anything else. */
export interface FoundLeague {
  ref: LeagueRef;
  name: string;
  leagueDate: string;
  season: number;
  access: LeagueAccess;
}

/**
 * The Organization an address names, or not found when there is none under
 * that Association or the signed-in user isn't a Member of the Association:
 * the two look the same to them (ADR 0004). An old address forwards to the
 * same page at the new one.
 */
export async function findOrganization({
  association,
  organization,
}: OrganizationNames): Promise<FoundOrganization> {
  const found = await organizationNamed(association, organization);
  await forwardOldAddress(
    organizationAddress({ association, organization }),
    organizationAddress(found.names),
  );
  return found;
}

/**
 * The Association an address names, by the name it has now or by an old one,
 * or null when there is none that the signed-in user is in. `addressName` is
 * the one it has now.
 */
export async function findAssociation(
  addressName: string,
): Promise<{ id: number; addressName: string } | null> {
  const supabase = await createClient();
  // RLS shows an old address only to someone who can read what it belonged to.
  const [current, old] = await Promise.all([
    supabase
      .from("association")
      .select("id, address_name")
      .eq("address_name", addressName)
      .maybeSingle(),
    supabase
      .from("old_address")
      .select("association(id, address_name)")
      .eq("address_name", addressName)
      .is("organization_id", null)
      .maybeSingle(),
  ]);
  const error = current.error ?? old.error;
  if (error) throw new Error(error.message);
  const found = current.data ?? old.data?.association;
  return found ? { id: found.id, addressName: found.address_name } : null;
}

/** Forwards to the page that was asked for when it was asked for below an old
 * address. Only for someone who may know what is there. */
export async function forwardOldAddress(
  from: string,
  to: string,
): Promise<void> {
  if (from === to) return;
  const asked = (await headers()).get(ASKED_PATH_HEADER);
  redirect(safeNextPath(forwardedPath(asked, from, to)) ?? to);
}

// Cached per request by the names themselves, so the layout and page share
// one lookup.
const organizationNamed = cache(
  async (
    association: string,
    organization: string,
  ): Promise<FoundOrganization> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("organization")
      .select("id, name, association_id, association!inner(address_name)")
      .eq("address_name", organization)
      .eq("association.address_name", association)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return { ...data, names: { association, organization } };
    return (
      (await organizationOnceNamed(association, organization)) ?? notFound()
    );
  },
);

/** The Organization at an address of which either name, or both, is old. */
async function organizationOnceNamed(
  association: string,
  organization: string,
): Promise<FoundOrganization | null> {
  const parent = await findAssociation(association);
  if (!parent) return null;

  const supabase = await createClient();
  const [current, old] = await Promise.all([
    supabase
      .from("organization")
      .select("id, name, association_id, address_name")
      .eq("association_id", parent.id)
      .eq("address_name", organization)
      .maybeSingle(),
    supabase
      .from("old_address")
      .select("organization(id, name, association_id, address_name)")
      .eq("association_id", parent.id)
      .eq("address_name", organization)
      .not("organization_id", "is", null)
      .is("league_id", null)
      .maybeSingle(),
  ]);
  const error = current.error ?? old.error;
  if (error) throw new Error(error.message);
  const found = current.data ?? old.data?.organization;
  if (!found) return null;
  const { address_name, ...row } = found;
  return {
    ...row,
    names: { association: parent.addressName, organization: address_name },
  };
}

/**
 * The League an address names, and what the signed-in user holds on it. Null
 * when it is hidden from them because they have no Role on it, for a page to
 * say "no access". Not found when there is no such League under that
 * Organization and Association. An old address forwards to the same page at the
 * new one, but only for someone with a Role on the League. RLS remains the
 * access boundary.
 */
export function findLeague({
  association,
  organization,
  league,
}: LeagueNames): Promise<FoundLeague | null> {
  return leagueNamed(association, organization, league);
}

const LEAGUE_COLUMNS =
  "id, name, league_date, season, organization_id, address_name";

const leagueNamed = cache(
  async (
    association: string,
    organization: string,
    league: string,
  ): Promise<FoundLeague | null> => {
    const supabase = await createClient();
    const [host, { data: visible, error }] = await Promise.all([
      organizationNamed(association, organization),
      // RLS only shows a League to someone who holds a Role on it.
      supabase.from("league").select(LEAGUE_COLUMNS).eq("address_name", league),
    ]);
    if (error) throw new Error(error.message);

    const found =
      visible.find((l) => l.organization_id === host.id) ??
      (await leagueOnceNamed(host.id, league));
    if (!found) {
      if (await isHidden(host, league)) return null;
      notFound();
    }
    const names = { ...host.names, league: found.address_name };
    await forwardOldAddress(
      leagueAddress({ association, organization, league }),
      leagueAddress(names),
    );
    return {
      ref: {
        associationId: host.association_id,
        leagueId: found.id,
        names,
      },
      name: found.name,
      leagueDate: found.league_date,
      season: found.season,
      access: await accessTo(found.id, host),
    };
  },
);

/** The League of an Organization that once had this address name, for someone
 * with a Role on it. */
async function leagueOnceNamed(organizationId: number, league: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("old_address")
    .select(`league(${LEAGUE_COLUMNS})`)
    .eq("organization_id", organizationId)
    .eq("address_name", league)
    .not("league_id", "is", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.league ?? null;
}

/**
 * Whether an Organization has a League with the date in this address name that
 * the signed-in user has no Role on. A Member may know the date and host of
 * those, but not their address names, so the date is what there is to go by.
 */
async function isHidden(
  host: FoundOrganization,
  league: string,
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("leagues_without_role", {
    target_association_id: host.association_id,
  });
  if (error) throw new Error(error.message);
  const date = leagueDateIn(league);
  return data.some(
    (hidden) =>
      hidden.league_date === date && hidden.organization_name === host.name,
  );
}

/**
 * What the signed-in user holds on a League: whether they're its Admin, and
 * their current Roles on its team. Null when they can't see the League at all
 * — not on its team and not an Admin, or no such League. For a server action,
 * which is given ids; a page uses findLeague.
 */
export async function getLeagueAccess({
  associationId,
  leagueId,
}: LeagueIds): Promise<LeagueAccess | null> {
  const supabase = await createClient();
  const { data: league, error } = await supabase
    .from("league")
    .select("organization_id")
    .eq("id", leagueId)
    .eq("association_id", associationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!league) return null;
  return accessTo(leagueId, {
    id: league.organization_id,
    association_id: associationId,
  });
}

/**
 * What the signed-in user holds on a League they can see. Its Admins are the
 * Organization Admins of the Organization that hosts it and the Association
 * Admins, as private.is_league_admin has it (Role in GLOSSARY.md).
 */
async function accessTo(
  leagueId: number,
  host: { id: number; association_id: number },
): Promise<LeagueAccess> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { isAdmin: false, roles: [] };

  const [
    associationAdmin,
    { data: membership, error: membershipError },
    { data: team, error: teamError },
  ] = await Promise.all([
    isAssociationAdmin(host.association_id),
    supabase
      .from("organization_member")
      .select("is_admin")
      .eq("organization_id", host.id)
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
    roles: team.map((entry) => entry.role),
  };
}
