import { cache } from "react";
import { notFound } from "next/navigation";

import { isAssociationAdmin } from "@/lib/associations/my-associations";
import type {
  LeagueIds,
  LeagueNames,
  LeagueRef,
  OrganizationNames,
} from "@/lib/leagues/address";
import { createClient } from "@/lib/supabase/server";
import type { LeagueAccess } from "@/lib/access/roles";

interface OrganizationIds {
  id: number;
  association_id: number;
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
 * the two look the same to them (ADR 0004).
 */
export function findOrganization({
  association,
  organization,
}: OrganizationNames): Promise<OrganizationIds> {
  return organizationNamed(association, organization);
}

// Cached per request by the names themselves, so the layout and page share
// one lookup.
const organizationNamed = cache(
  async (
    association: string,
    organization: string,
  ): Promise<OrganizationIds> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("organization")
      .select("id, association_id, association!inner(address_name)")
      .eq("address_name", organization)
      .eq("association.address_name", association)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) notFound();
    return { id: data.id, association_id: data.association_id };
  },
);

/**
 * The League an address names, and what the signed-in user holds on it. Null
 * when they may be missing a Role on it, for a page to say "no access".
 * Not found when the Organization isn't, and when the League surely isn't
 * under it: they would see it there as its Admin, or they see it elsewhere.
 * RLS remains the access boundary.
 */
export function findLeague({
  association,
  organization,
  league,
}: LeagueNames): Promise<FoundLeague | null> {
  return leagueNamed(association, organization, league);
}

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
      supabase
        .from("league")
        .select("id, name, league_date, season, organization_id")
        .eq("address_name", league),
    ]);
    if (error) throw new Error(error.message);

    const found = visible.find((l) => l.organization_id === host.id);
    if (!found) {
      if (visible.length > 0 || (await isOrganizationAdmin(host))) notFound();
      return null;
    }
    return {
      ref: {
        associationId: host.association_id,
        leagueId: found.id,
        names: { association, organization, league },
      },
      name: found.name,
      leagueDate: found.league_date,
      season: found.season,
      access: await accessTo(found.id, host),
    };
  },
);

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

async function accessTo(
  leagueId: number,
  host: OrganizationIds,
): Promise<LeagueAccess> {
  const supabase = await createClient();
  const userId = await signedInUserId();
  if (!userId) return { isAdmin: false, roles: [] };

  const [isAdmin, { data: team, error }] = await Promise.all([
    isOrganizationAdmin(host),
    supabase
      .from("league_team_member")
      .select("role")
      .eq("league_id", leagueId)
      .eq("user_id", userId)
      .is("ended_at", null),
  ]);
  if (error) throw new Error(error.message);
  return { isAdmin, roles: team.map((entry) => entry.role) };
}

/**
 * Whether the signed-in user is Admin of the Leagues an Organization hosts:
 * its Organization Admins are, and the Association Admins, as
 * private.is_league_admin has it (Role in GLOSSARY.md).
 */
async function isOrganizationAdmin(host: OrganizationIds): Promise<boolean> {
  const supabase = await createClient();
  const userId = await signedInUserId();
  if (!userId) return false;

  const [associationAdmin, { data: membership, error }] = await Promise.all([
    isAssociationAdmin(host.association_id),
    supabase
      .from("organization_member")
      .select("is_admin")
      .eq("organization_id", host.id)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  return associationAdmin || (membership?.is_admin ?? false);
}

async function signedInUserId(): Promise<string | undefined> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims.sub;
}
