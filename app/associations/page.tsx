import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import {
  ASSOCIATION_COOKIE,
  rememberedAssociationId,
  resolveLanding,
} from "@/lib/associations/landing";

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

  const { data: memberships, error: membershipsError } = await supabase
    .from("association_member")
    .select("association(id, name)")
    .eq("user_id", userId);
  if (membershipsError) throw new Error(membershipsError.message);
  const associations = (memberships ?? [])
    .map((membership) => membership.association)
    .sort((a, b) => a.name.localeCompare(b.name));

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
    associations.map((association) => association.id),
    rememberedAssociationId(cookieStore.get(ASSOCIATION_COOKIE)?.value),
  );
  // No remembered Association and several to choose from: Profile lists them.
  redirect(landing === "picker" ? "/profile" : `/associations/${landing}`);
}
