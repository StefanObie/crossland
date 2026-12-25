import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { leagueAddress } from "@/lib/leagues/address";
import { splitLeagues } from "@/lib/leagues/split";
import { leagueToday } from "@/lib/leagues/today";
import { ROLE_LABEL } from "@/lib/access/roles";
import {
  removeFromDefaultTeam,
  setDefaultTeamRole,
} from "@/lib/associations/default-team-actions";
import { loadAssociationAdmins } from "@/lib/associations/association-admins";
import { getMyAssociations } from "@/lib/associations/my-associations";
import { associationTabs } from "@/lib/associations/tabs";
import { teamRows } from "@/lib/associations/team-rows";
import type { OrganizationRef } from "@/lib/members/actions";
import { serviceAccountEmail } from "@/lib/swim/drive";
import { driveFolderLink } from "@/lib/swim/drive-folder";
import {
  InviteAssociationAdminForm,
  InviteForm,
} from "@/components/invitations/invite-form";
import { PendingInvitations } from "@/components/invitations/pending-invitations";
import { NewLeagueButton } from "@/components/leagues/new-league-button";
import { MembersList } from "@/components/members/members-list";
import { AgeUpload } from "@/components/associations/age-upload";
import { AssociationAdminsList } from "@/components/associations/association-admins-list";
import { SwimFolderForm } from "@/components/associations/swim-folder-form";
import { TeamRoles } from "@/components/associations/team-roles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Params = Promise<{ associationId: string }>;
type SearchParams = Promise<{ tab?: string | string[] }>;

// The Association home: Leagues for every Member, Members and Default team
// for Admins, Association admins, Swim folder and Ages for Association Admins.
// It's also where an Invitation lands someone with no League Role.
export default function AssociationPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<div className="h-24" />}>
      <AssociationSection params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function AssociationSection({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { associationId } = await params;
  const { tab: tabParam } = await searchParams;
  const associationIdNum = Number(associationId);
  if (!Number.isInteger(associationIdNum)) notFound();

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) notFound();

  // Only its Members and Association Admins can see an Association, so for
  // anyone else there's nothing here.
  const associations = await getMyAssociations();
  const association = associations.find((a) => a.id === associationIdNum);
  if (!association) notFound();

  const { isAdmin } = association;
  const tabs = associationTabs(association);
  const requested = Array.isArray(tabParam) ? tabParam[0] : tabParam;
  // A tab the user may not see falls back to Leagues.
  const tab = tabs.find((t) => t.id === requested)?.id ?? "leagues";

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{association.name}</h1>
      {tabs.length > 1 && (
        <nav className="flex flex-wrap gap-1 border-b" aria-label="Association">
          {tabs.map((t) => (
            <Link
              key={t.id}
              href={
                t.id === "leagues"
                  ? `/associations/${associationIdNum}`
                  : `/associations/${associationIdNum}?tab=${t.id}`
              }
              aria-current={t.id === tab ? "page" : undefined}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
                t.id === tab
                  ? "border-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      )}
      {tab === "leagues" && (
        <LeaguesTab association={association} isAdmin={isAdmin} />
      )}
      {tab === "members" && (
        <MembersTab associationId={associationIdNum} userId={userId} />
      )}
      {tab === "team" && <TeamTab associationId={associationIdNum} />}
      {tab === "admins" && (
        <AssociationAdminsTab
          associationId={associationIdNum}
          userId={userId}
        />
      )}
      {tab === "swim" && <SwimTab associationId={associationIdNum} />}
      {tab === "ages" && <AgeUpload associationId={associationIdNum} />}
    </div>
  );
}

async function LeaguesTab({
  association,
  isAdmin,
}: {
  association: { id: number; name: string };
  isAdmin: boolean;
}) {
  const supabase = await createClient();
  const [
    { data: leagues, error },
    { data: withoutRole, error: withoutRoleError },
    { data: organizations, error: organizationsError },
  ] = await Promise.all([
    supabase
      .from("league")
      .select("id, name, league_date, season, organization(name)")
      .eq("association_id", association.id),
    supabase.rpc("leagues_without_role", {
      target_association_id: association.id,
    }),
    supabase
      .from("organization")
      .select("id")
      .eq("association_id", association.id),
  ]);
  const failed = error ?? withoutRoleError ?? organizationsError;
  if (failed) {
    return <p className="text-sm text-destructive">{failed.message}</p>;
  }

  const { upcoming, past } = splitLeagues<ListedLeague>(
    [
      ...(leagues ?? []).map(({ id, season, organization, ...league }) => ({
        ...league,
        organization_name: organization.name,
        withRole: { id, season },
      })),
      ...(withoutRole ?? []).map((league) => ({ ...league, withRole: null })),
    ],
    leagueToday(),
  );
  const showHost = (organizations ?? []).length > 1;

  return (
    <div className="flex flex-col gap-6">
      {isAdmin && (
        <div>
          <NewLeagueButton association={association} />
        </div>
      )}
      <LeagueGroup
        title="Upcoming"
        associationId={association.id}
        leagues={upcoming}
        showHost={showHost}
      />
      <LeagueGroup
        title="Past"
        associationId={association.id}
        leagues={past}
        showHost={showHost}
      />
    </div>
  );
}

/** A League on the Leagues tab. `withRole` is what only someone with a Role on
 * it gets, and null for everyone else. */
type ListedLeague = {
  name: string;
  league_date: string;
  organization_name: string;
  withRole: { id: number; season: number } | null;
};

function LeagueGroup({
  title,
  associationId,
  leagues,
  showHost,
}: {
  title: string;
  associationId: number;
  leagues: ListedLeague[];
  showHost: boolean;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {leagues.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No {title.toLowerCase()} leagues.
        </p>
      ) : (
        leagues.map((league, index) =>
          league.withRole ? (
            <Link
              key={league.withRole.id}
              href={leagueAddress({
                associationId,
                leagueId: league.withRole.id,
              })}
            >
              <LeagueCard
                league={league}
                showHost={showHost}
                className="hover:bg-accent transition-colors"
              />
            </Link>
          ) : (
            // Two of these can look the same, and they have no id to tell them
            // apart by.
            <LeagueCard
              key={`without-role-${index}`}
              league={league}
              showHost={showHost}
              className="shadow-none"
            />
          ),
        )
      )}
    </section>
  );
}

function LeagueCard({
  league: { name, league_date, organization_name, withRole },
  showHost,
  className,
}: {
  league: ListedLeague;
  showHost: boolean;
  className: string;
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{name}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {league_date}
          {withRole && ` · Season ${withRole.season}`}
        </p>
        {showHost && (
          <p className="text-sm text-muted-foreground">{organization_name}</p>
        )}
        {!withRole && (
          <p className="text-sm text-muted-foreground">
            You&apos;re not on this league&apos;s team
          </p>
        )}
      </CardHeader>
    </Card>
  );
}

// Every Association has exactly one Organization for now, so its tabs show that
// one's Members, Invitations and Default team.
async function onlyOrganization(
  associationId: number,
): Promise<OrganizationRef> {
  const supabase = await createClient();
  const { data: organization, error } = await supabase
    .from("organization")
    .select("id")
    .eq("association_id", associationId)
    .single();
  if (error) throw new Error(error.message);
  return { id: organization.id, associationId };
}

// The pending Invitations to an Organization, or to be Association Admin of an
// Association, latest first.
async function pendingInvitations(
  to: "organization_id" | "association_id",
  id: number,
) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("invitation")
    .select("id, email, role, league_id, expires_at, invited_by_email")
    .eq(to, id)
    .is("accepted_at", null)
    .is("cancelled_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data.map((invitation) => ({
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    leagueId: invitation.league_id,
    expiresOn: new Date(invitation.expires_at).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }),
    sentBy: invitation.invited_by_email,
  }));
}

// Members, pending Invitations and the invite form in one place.
async function MembersTab({
  associationId,
  userId,
}: {
  associationId: number;
  userId: string;
}) {
  const supabase = await createClient();
  const organization = await onlyOrganization(associationId);
  const [
    { data: members, error: membersError },
    { data: leagues, error: leaguesError },
    invitations,
    associationAdmins,
  ] = await Promise.all([
    supabase.rpc("organization_members", {
      target_organization_id: organization.id,
    }),
    supabase
      .from("league")
      .select("id, name")
      .eq("organization_id", organization.id)
      .order("league_date", { ascending: false }),
    pendingInvitations("organization_id", organization.id),
    loadAssociationAdmins(associationId),
  ]);
  if (leaguesError) throw new Error(leaguesError.message);
  const associationAdminIds = new Set(associationAdmins.map((a) => a.user_id));

  if (membersError) {
    return <p className="text-sm text-destructive">{membersError.message}</p>;
  }

  const leagueNames = new Map((leagues ?? []).map((l) => [l.id, l.name]));
  const rows = invitations.map(({ role, leagueId, ...invitation }) => ({
    ...invitation,
    roleText: role
      ? `${ROLE_LABEL[role]} on ${
          leagueId === null
            ? "the default team"
            : (leagueNames.get(leagueId) ?? "a league that's gone")
        }`
      : "No role",
  }));

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <MembersList
        organization={organization}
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
        <PendingInvitations associationId={associationId} rows={rows} />
      </section>
      <Card>
        <CardHeader>
          <CardTitle>New invitation</CardTitle>
        </CardHeader>
        <CardContent>
          <InviteForm organization={organization} leagues={leagues ?? []} />
        </CardContent>
      </Card>
    </div>
  );
}

// The same for the Association Admin Role, which isn't held on an Organization.
async function AssociationAdminsTab({
  associationId,
  userId,
}: {
  associationId: number;
  userId: string;
}) {
  const supabase = await createClient();
  const [{ data: admins, error }, invitations] = await Promise.all([
    supabase.rpc("association_admins", {
      target_association_id: associationId,
    }),
    pendingInvitations("association_id", associationId),
  ]);
  if (error) throw new Error(error.message);

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        An Association Admin can do everything in every organization of the
        association, without being a member.
      </p>
      <AssociationAdminsList
        associationId={associationId}
        rows={admins.map((admin) => ({
          userId: admin.user_id,
          email: admin.email,
          isYou: admin.user_id === userId,
        }))}
      />
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Pending invitations</h2>
        <PendingInvitations
          associationId={associationId}
          rows={invitations.map((invitation) => ({
            id: invitation.id,
            email: invitation.email,
            roleText: "Association Admin",
            expiresOn: invitation.expiresOn,
            sentBy: invitation.sentBy,
          }))}
        />
      </section>
      <Card>
        <CardHeader>
          <CardTitle>Invite an Association Admin</CardTitle>
        </CardHeader>
        <CardContent>
          <InviteAssociationAdminForm associationId={associationId} />
        </CardContent>
      </Card>
    </div>
  );
}

async function TeamTab({ associationId }: { associationId: number }) {
  const supabase = await createClient();
  const organization = await onlyOrganization(associationId);
  const [
    { data: members, error },
    { data: team, error: teamError },
    associationAdmins,
  ] = await Promise.all([
    supabase.rpc("organization_members", {
      target_organization_id: organization.id,
    }),
    supabase
      .from("default_team_member")
      .select("user_id, role")
      .eq("organization_id", organization.id),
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
      setRole={setDefaultTeamRole.bind(null, organization)}
      remove={removeFromDefaultTeam.bind(null, organization)}
    />
  );
}

// Where Swim import fetches each League's Swim results file from (#71).
async function SwimTab({ associationId }: { associationId: number }) {
  const supabase = await createClient();
  const { data: swimFolder, error: swimFolderError } = await supabase
    .from("swim_folder")
    .select("drive_folder_id")
    .eq("association_id", associationId)
    .maybeSingle();
  if (swimFolderError) throw new Error(swimFolderError.message);

  return (
    <div className="max-w-xl">
      <SwimFolderForm
        associationId={associationId}
        currentLink={
          swimFolder ? driveFolderLink(swimFolder.drive_folder_id) : ""
        }
        serviceAccountEmail={serviceAccountEmail()}
      />
    </div>
  );
}
