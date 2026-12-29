import { Suspense } from "react";
import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { findOrganization } from "@/lib/access/league-access";
import {
  organizationAddress,
  type OrganizationNames,
} from "@/lib/leagues/address";
import { ROLE_LABEL } from "@/lib/access/roles";
import {
  removeFromDefaultTeam,
  setDefaultTeamRole,
} from "@/lib/associations/default-team-actions";
import { loadAssociationAdmins } from "@/lib/associations/association-admins";
import { hasSeveralOrganizations } from "@/lib/associations/memberships";
import { getMyAssociations } from "@/lib/associations/my-associations";
import { organizationTabs, requestedTab } from "@/lib/associations/tabs";
import { teamRows } from "@/lib/associations/team-rows";
import { placeName } from "@/lib/header/header";
import { pendingInvitations } from "@/lib/invitations/pending";
import { InviteForm } from "@/components/invitations/invite-form";
import { PendingInvitations } from "@/components/invitations/pending-invitations";
import { AddressForm } from "@/components/leagues/address-form";
import { LeagueList } from "@/components/leagues/league-list";
import { NewLeagueButton } from "@/components/leagues/new-league-button";
import { NoAccess } from "@/components/leagues/no-access";
import { MembersList } from "@/components/members/members-list";
import { AgeUpload } from "@/components/associations/age-upload";
import {
  AssociationAdminsTab,
  SwimTab,
} from "@/components/associations/association-admin-tabs";
import { TabNav } from "@/components/associations/tab-nav";
import { TeamRoles } from "@/components/associations/team-roles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Params = Promise<OrganizationNames>;
type SearchParams = Promise<{ tab?: string | string[] }>;

// The Organization page: Leagues for every Member, and Members, Default team
// and Address for Admins. While it is its Association's only one, Association
// Admins also get what app/[association]/page.tsx has with several.
export default function OrganizationPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<div className="h-24" />}>
      <OrganizationSection params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function OrganizationSection({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const names = await params;
  const { tab: tabParam } = await searchParams;

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) notFound();

  // Only someone in its Association can see an Organization, so for anyone else
  // there's nothing here.
  const { id: organizationId, association_id: associationId } =
    await findOrganization(names);
  const associations = await getMyAssociations();
  const association = associations.find((a) => a.id === associationId);
  const organization = association?.organizations.find(
    (o) => o.id === organizationId,
  );
  if (!association || !organization) notFound();
  if (!organization.canOpen) {
    return (
      <NoAccess>
        You&apos;re not a Member of this organization. Ask one of its Admins to
        invite you.
      </NoAccess>
    );
  }

  const several = hasSeveralOrganizations(association);
  const tabs = organizationTabs(association, organization);
  const tab = requestedTab(tabs, tabParam);
  const name = placeName({ association, organization });

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{name}</h1>
      <TabNav
        label={several ? "Organization" : "Association"}
        tabs={tabs}
        current={tab}
        address={organizationAddress(names)}
      />
      {tab === "leagues" && (
        <div className="flex flex-col gap-6">
          {organization.isAdmin && (
            <div>
              <NewLeagueButton organization={{ id: organizationId, name }} />
            </div>
          )}
          <LeagueList associationId={associationId} host={organization} />
        </div>
      )}
      {tab === "members" && (
        <MembersTab
          organizationId={organizationId}
          associationId={associationId}
          userId={userId}
        />
      )}
      {tab === "team" && (
        <TeamTab
          organizationId={organizationId}
          associationId={associationId}
        />
      )}
      {tab === "address" && (
        <div className="flex flex-col gap-8">
          {association.isAssociationAdmin && !several && (
            <AddressForm
              label="Association address"
              target={{ level: "association", id: associationId, names }}
            />
          )}
          <AddressForm
            label="Organization address"
            target={{ level: "organization", id: organizationId, names }}
          />
        </div>
      )}
      {tab === "admins" && (
        <AssociationAdminsTab associationId={associationId} userId={userId} />
      )}
      {tab === "swim" && <SwimTab associationId={associationId} />}
      {tab === "ages" && <AgeUpload associationId={associationId} />}
    </div>
  );
}

// Members, pending Invitations and the invite form in one place.
async function MembersTab({
  organizationId,
  associationId,
  userId,
}: {
  organizationId: number;
  associationId: number;
  userId: string;
}) {
  const supabase = await createClient();
  const [
    { data: members, error: membersError },
    { data: leagues, error: leaguesError },
    invitations,
    associationAdmins,
  ] = await Promise.all([
    supabase.rpc("organization_members", {
      target_organization_id: organizationId,
    }),
    supabase
      .from("league")
      .select("id, name")
      .eq("organization_id", organizationId)
      .order("league_date", { ascending: false }),
    pendingInvitations("organization_id", organizationId),
    loadAssociationAdmins(associationId),
  ]);
  if (leaguesError) throw new Error(leaguesError.message);
  const associationAdminIds = new Set(associationAdmins.map((a) => a.user_id));

  if (membersError) {
    return <p className="text-sm text-destructive">{membersError.message}</p>;
  }

  const leagueNames = new Map((leagues ?? []).map((l) => [l.id, l.name]));
  const rows = invitations.map(
    ({ role, leagueId, asFirstAdmin, ...invitation }) => ({
      ...invitation,
      roleText: role
        ? `${ROLE_LABEL[role]} on ${
            leagueId === null
              ? "the default team"
              : (leagueNames.get(leagueId) ?? "a league that's gone")
          }`
        : asFirstAdmin
          ? "Organization Admin"
          : "No role",
    }),
  );

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <MembersList
        organizationId={organizationId}
        rows={(members ?? []).map((member) => ({
          userId: member.user_id,
          email: member.email,
          isOrganizationAdmin: member.is_admin,
          isAssociationAdmin: associationAdminIds.has(member.user_id),
          isYou: member.user_id === userId,
        }))}
      />
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Pending invitations</h2>
        <PendingInvitations rows={rows} />
      </section>
      <Card>
        <CardHeader>
          <CardTitle>New invitation</CardTitle>
        </CardHeader>
        <CardContent>
          <InviteForm organizationId={organizationId} leagues={leagues ?? []} />
        </CardContent>
      </Card>
    </div>
  );
}

async function TeamTab({
  organizationId,
  associationId,
}: {
  organizationId: number;
  associationId: number;
}) {
  const supabase = await createClient();
  const [
    { data: members, error },
    { data: team, error: teamError },
    associationAdmins,
  ] = await Promise.all([
    supabase.rpc("organization_members", {
      target_organization_id: organizationId,
    }),
    supabase
      .from("default_team_member")
      .select("user_id, role")
      .eq("organization_id", organizationId),
    loadAssociationAdmins(associationId),
  ]);
  if (teamError) throw new Error(teamError.message);
  if (error) {
    return <p className="text-sm text-destructive">{error.message}</p>;
  }

  return (
    <TeamRoles
      title="Default team"
      description={
        <>
          A new league&apos;s team starts as a copy of this one, and can then be
          changed for that league. Changes here don&apos;t reach leagues that
          already exist.
        </>
      }
      rows={teamRows(members ?? [], team ?? [], associationAdmins)}
      setRole={setDefaultTeamRole.bind(null, organizationId)}
      remove={removeFromDefaultTeam.bind(null, organizationId)}
    />
  );
}
