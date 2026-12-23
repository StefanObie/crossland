import { Suspense } from "react";
import Link from "next/link";

import { signOut } from "@/lib/auth/actions";
import { createClient } from "@/lib/supabase/server";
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
  const userId = claims?.claims.sub ?? "";

  const { data: memberships, error: membershipsError } = await supabase
    .from("association_member")
    .select("association(id, name)")
    .eq("user_id", userId);
  if (membershipsError) throw new Error(membershipsError.message);
  const associations = (memberships ?? [])
    .map((membership) => membership.association)
    .sort((a, b) => a.name.localeCompare(b.name));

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
        {associations.map((association) => (
          <Link key={association.id} href={`/associations/${association.id}`}>
            <Card className="hover:bg-accent transition-colors">
              <CardHeader>
                <CardTitle>{association.name}</CardTitle>
              </CardHeader>
            </Card>
          </Link>
        ))}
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
