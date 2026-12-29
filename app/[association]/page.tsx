import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { findAssociation, forwardOldAddress } from "@/lib/access/league-access";
import {
  hasSeveralOrganizations,
  type MyAssociation,
} from "@/lib/associations/memberships";
import { getMyAssociations } from "@/lib/associations/my-associations";
import { associationTabs, requestedTab } from "@/lib/associations/tabs";
import {
  organizationsWithoutAdmin,
  type WaitingOrganization,
} from "@/lib/invitations/pending";
import { associationAddress, organizationAddress } from "@/lib/leagues/address";
import { createClient } from "@/lib/supabase/server";
import { AgeUpload } from "@/components/associations/age-upload";
import {
  AssociationAdminsTab,
  SwimTab,
} from "@/components/associations/association-admin-tabs";
import { TabNav } from "@/components/associations/tab-nav";
import { InviteFirstAdminAgain } from "@/components/invitations/first-admin-forms";
import { AddressForm } from "@/components/leagues/address-form";
import { LeagueList } from "@/components/leagues/league-list";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Params = Promise<{ association: string }>;
type SearchParams = Promise<{ tab?: string | string[] }>;

// The page of an Association with several Organizations. One with a single
// Organization forwards to that one's page, which has all of this (ADR 0004).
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
  const { association: asked } = await params;
  const { tab: tabParam } = await searchParams;

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) notFound();

  const found = await findAssociation(asked);
  const associations = await getMyAssociations();
  const association = associations.find((a) => a.id === found?.id);
  if (!association) notFound();

  const { id: associationId, addressName } = association;
  if (!hasSeveralOrganizations(association)) {
    const [only] = association.organizations;
    redirect(organizationAddress(only.names));
  }
  const address = associationAddress(addressName);
  await forwardOldAddress(associationAddress(asked), address);

  const tabs = associationTabs(association);
  const tab = requestedTab(tabs, tabParam);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{association.name}</h1>
      <TabNav label="Association" tabs={tabs} current={tab} address={address} />
      {tab === "overview" && (
        <div className="flex flex-col gap-6">
          <Organizations association={association} />
          <LeagueList associationId={associationId} host={null} />
        </div>
      )}
      {tab === "admins" && (
        <AssociationAdminsTab associationId={associationId} userId={userId} />
      )}
      {tab === "swim" && <SwimTab associationId={associationId} />}
      {tab === "ages" && <AgeUpload associationId={associationId} />}
      {tab === "address" && (
        <AddressForm
          label="Association address"
          target={{
            level: "association",
            id: associationId,
            names: { association: addressName },
          }}
        />
      )}
    </div>
  );
}

/** All of them, but only those the user can open are links. Association Admins
 * also see which ones wait for their first Admin. */
async function Organizations({ association }: { association: MyAssociation }) {
  const waiting = association.isAssociationAdmin
    ? await organizationsWithoutAdmin(association.id)
    : [];

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">Organizations</h2>
      {association.organizations.map((organization) => {
        const title = (
          <CardHeader>
            <CardTitle>{organization.name}</CardTitle>
          </CardHeader>
        );
        const address = organizationAddress(organization.names);
        const withoutAdmin = waiting.find((w) => w.id === organization.id);
        if (withoutAdmin) {
          return (
            <Card key={organization.id}>
              <Link
                href={address}
                className="block rounded-t-xl transition-colors hover:bg-accent"
              >
                {title}
              </Link>
              <CardContent className="flex flex-col gap-3">
                <WaitingForAdmin invitation={withoutAdmin.invitation} />
                <InviteFirstAdminAgain
                  associationId={association.id}
                  organizationId={organization.id}
                  organizationName={organization.name}
                  lastEmail={withoutAdmin.invitation?.email ?? null}
                />
              </CardContent>
            </Card>
          );
        }
        return organization.canOpen ? (
          <Link key={organization.id} href={address}>
            <Card className="hover:bg-accent transition-colors">{title}</Card>
          </Link>
        ) : (
          <Card key={organization.id} className="shadow-none">
            {title}
          </Card>
        );
      })}
    </section>
  );
}

function WaitingForAdmin({
  invitation,
}: Pick<WaitingOrganization, "invitation">) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="font-medium">Waiting for its first admin</p>
      <p className="break-words text-muted-foreground">
        {invitation === null
          ? "There is no open invitation."
          : invitation.hasExpired
            ? `The invitation to ${invitation.email} expired on ${invitation.expiresOn}.`
            : `Invitation sent to ${invitation.email}, expires ${invitation.expiresOn}.`}
      </p>
    </div>
  );
}
