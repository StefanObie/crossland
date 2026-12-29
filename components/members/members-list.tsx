"use client";

import { useTransition } from "react";
import { toast } from "sonner";

import {
  removeMember,
  setMemberAdmin,
  type MemberChangeResult,
} from "@/lib/members/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface MemberRow {
  userId: string;
  email: string;
  isOrganizationAdmin: boolean;
  /** Keeps their access whatever happens to this membership. */
  isAssociationAdmin: boolean;
  isYou: boolean;
}

/**
 * An Organization's Members with their Admin status. An Admin can make a
 * Member an Organization Admin, demote one, or remove a Member. The database
 * refuses to demote or remove the last one, and the reason is shown here.
 * Association Admins are marked, but that Role isn't changed here.
 */
export function MembersList({
  organizationId,
  rows,
}: {
  organizationId: number;
  rows: MemberRow[];
}) {
  const [isPending, startTransition] = useTransition();

  function run(change: () => Promise<MemberChangeResult>) {
    startTransition(async () => {
      const { error } = await change();
      if (error) toast.error(error);
    });
  }

  // An Organization that waits for its first Admin has none (#105).
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No members yet.</p>;
  }

  return (
    <ul className="flex flex-col divide-y rounded-md border">
      {rows.map((row) => (
        <li
          key={row.userId}
          className="flex items-center justify-between gap-4 p-3"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="max-w-full truncate font-medium">{row.email}</p>
            {row.isYou && <Badge variant="outline">You</Badge>}
            {row.isOrganizationAdmin && (
              <Badge variant="secondary">Organization Admin</Badge>
            )}
            {row.isAssociationAdmin && <Badge>Association Admin</Badge>}
          </div>
          <div className="flex shrink-0 gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() =>
                run(() =>
                  setMemberAdmin(
                    organizationId,
                    row.userId,
                    !row.isOrganizationAdmin,
                  ),
                )
              }
            >
              {row.isOrganizationAdmin ? "Demote" : "Make Admin"}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="sm" disabled={isPending}>
                  Remove
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove {row.email}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {row.isAssociationAdmin
                      ? "They leave the Default team and all league teams, but keep access to everything as Association Admin."
                      : "They lose access to every league of this association, including the Default team and all league teams."}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() =>
                      run(() => removeMember(organizationId, row.userId))
                    }
                  >
                    Remove
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </li>
      ))}
    </ul>
  );
}
