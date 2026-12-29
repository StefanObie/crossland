import { Suspense } from "react";
import Link from "next/link";

import { signOut } from "@/lib/auth/actions";
import { createClient } from "@/lib/supabase/server";
import { getMyAssociations } from "@/lib/associations/my-associations";
import {
  hasSeveralOrganizations,
  type MyAssociation,
} from "@/lib/associations/memberships";
import { associationAddress, organizationAddress } from "@/lib/leagues/address";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";

export default function ProfilePage() {
  return (
    <Suspense fallback={<div className="h-24" />}>
      <Profile />
    </Suspense>
  );
}

async function Profile() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();

  const associations = await getMyAssociations();

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Profile</h1>
        <p className="text-sm text-muted-foreground">{claims?.claims.email}</p>
      </div>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Associations</h2>
        {associations.length === 0 && (
          <p className="text-sm text-muted-foreground">
            You&apos;re not in an association yet.
          </p>
        )}
        {associations.map((association) =>
          hasSeveralOrganizations(association) ? (
            <OrganizationGroup key={association.id} association={association} />
          ) : (
            <LinkCard
              key={association.id}
              href={associationAddress(association.addressName)}
              name={association.name}
            />
          ),
        )}
        <Button asChild variant="outline" size="sm" className="self-start">
          <Link href="/associations/new">Create association</Link>
        </Button>
      </section>

      <section className="flex items-center gap-2">
        <h2 className="text-lg font-semibold">Theme</h2>
        <ThemeSwitcher />
      </section>

      <form action={signOut}>
        <Button type="submit" variant="outline">
          Log out
        </Button>
      </form>
    </div>
  );
}

/** The Organizations of an Association that the user can open, as the switcher
 * at the top lists them. */
function OrganizationGroup({ association }: { association: MyAssociation }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-medium">
        <Link
          href={associationAddress(association.addressName)}
          className="hover:underline"
        >
          {association.name}
        </Link>
      </h3>
      {association.organizations
        .filter((organization) => organization.canOpen)
        .map((organization) => (
          <LinkCard
            key={organization.id}
            href={organizationAddress({
              association: association.addressName,
              organization: organization.addressName,
            })}
            name={organization.name}
          />
        ))}
    </div>
  );
}

function LinkCard({ href, name }: { href: string; name: string }) {
  return (
    <Link href={href}>
      <Card className="hover:bg-accent transition-colors">
        <CardHeader>
          <CardTitle>{name}</CardTitle>
        </CardHeader>
      </Card>
    </Link>
  );
}
