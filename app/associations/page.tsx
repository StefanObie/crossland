import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { getMyAssociations } from "@/lib/associations/my-associations";
import { ASSOCIATION_COOKIE, resolveLanding } from "@/lib/associations/landing";
import { associationAddress } from "@/lib/leagues/address";

export default function AssociationsPage() {
  return (
    <Suspense fallback={<div className="h-24" />}>
      <Landing />
    </Suspense>
  );
}

// Lands on the remembered Association, the user's only one, or Profile's
// Association list. A user with no Association goes to create one, unless an
// Invitation is waiting for them (#34).
async function Landing(): Promise<null> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect("/auth/login");

  const associations = await getMyAssociations();

  if (associations.length === 0) {
    const { data: pending, error: pendingError } = await supabase.rpc(
      "my_pending_invitations",
    );
    if (pendingError) throw new Error(pendingError.message);
    redirect(
      pending && pending.length > 0
        ? "/associations/pending-invitation"
        : "/associations/new",
    );
  }

  const cookieStore = await cookies();
  const landing = resolveLanding(
    associations.map((association) => association.addressName),
    cookieStore.get(ASSOCIATION_COOKIE)?.value,
  );
  // No remembered Association and several to choose from: Profile lists them.
  redirect(landing === null ? "/profile" : associationAddress(landing));
}
