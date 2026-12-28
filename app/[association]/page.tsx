import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";

import { getMyAssociations } from "@/lib/associations/my-associations";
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
// forwards to that one's page.
async function ForwardToOrganization({
  params,
}: {
  params: Params;
}): Promise<null> {
  const { association: addressName } = await params;
  const associations = await getMyAssociations();
  const association = associations.find((a) => a.addressName === addressName);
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
      association: addressName,
      organization: organization.address_name,
    }),
  );
}
