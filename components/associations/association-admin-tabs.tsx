import { createClient } from "@/lib/supabase/server";
import { pendingInvitations } from "@/lib/invitations/pending";
import { serviceAccountEmail } from "@/lib/swim/drive";
import { driveFolderLink } from "@/lib/swim/drive-folder";
import { AssociationAdminsList } from "@/components/associations/association-admins-list";
import { SwimFolderForm } from "@/components/associations/swim-folder-form";
import { AddOrganizationForm } from "@/components/invitations/first-admin-forms";
import { InviteAssociationAdminForm } from "@/components/invitations/invite-form";
import { PendingInvitations } from "@/components/invitations/pending-invitations";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Who holds the Association Admin Role, its pending Invitations, the form to
 * send one, and the one to add another Organization. */
export async function AssociationAdminsTab({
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
      <Card>
        <CardHeader>
          <CardTitle>Add another organization</CardTitle>
        </CardHeader>
        <CardContent>
          <AddOrganizationForm associationId={associationId} />
        </CardContent>
      </Card>
    </div>
  );
}

/** Where Swim import fetches each League's Swim results file from (#71). */
export async function SwimTab({ associationId }: { associationId: number }) {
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
