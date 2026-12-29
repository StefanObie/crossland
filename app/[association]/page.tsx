import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";

import { findAssociation } from "@/lib/access/league-access";
import { organizationAddress } from "@/lib/leagues/address";
import { createClient } from "@/lib/supabase/server";

type Params = Promise<{ association: string }>;

export default function AssociationPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="h-24" />}>
      <ForwardToOrganization params={params} />
    </Suspense>
  );
}

// Every Association has exactly one Organization for now, so its address
// forwards to that one's page. An old one does too.
async function ForwardToOrganization({
  params,
}: {
  params: Params;
}): Promise<null> {
  const association = await findAssociation((await params).association);
  if (!association) notFound();

  const supabase = await createClient();
  const { data: organization, error } = await supabase
    .from("organization")
    .select("address_name")
    .eq("association_id", association.id)
    .single();
  if (error) throw new Error(error.message);
  redirect(
    organizationAddress({
      association: association.addressName,
      organization: organization.address_name,
    }),
  );
}
