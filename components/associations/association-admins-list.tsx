"use client";

import { useTransition } from "react";
import { toast } from "sonner";

import { removeAssociationAdmin } from "@/lib/associations/association-admin-actions";
import { LAST_ASSOCIATION_ADMIN } from "@/lib/associations/last-association-admin";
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

export interface AssociationAdminRow {
  userId: string;
  email: string;
  isYou: boolean;
}

/**
 * An Association's Association Admins, who can remove each other and
 * themselves. The last one can't be removed: the button is off and the reason
 * is shown, and the database refuses it too.
 */
export function AssociationAdminsList({
  associationId,
  rows,
}: {
  associationId: number;
  rows: AssociationAdminRow[];
}) {
  const [isPending, startTransition] = useTransition();
  const onlyOne = rows.length === 1;

  function remove(userId: string) {
    startTransition(async () => {
      const result = await removeAssociationAdmin(associationId, userId);
      if (result?.error) toast.error(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y rounded-md border">
        {rows.map((row) => (
          <li
            key={row.userId}
            className="flex items-center justify-between gap-4 p-3"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="max-w-full truncate font-medium">{row.email}</p>
              {row.isYou && <Badge variant="outline">You</Badge>}
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isPending || onlyOne}
                  aria-describedby={onlyOne ? "last-admin" : undefined}
                >
                  Remove
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    {row.isYou
                      ? "Remove yourself as Association Admin?"
                      : `Remove ${row.email} as Association Admin?`}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {row.isYou
                      ? "You stay a member of any organization you belong to, but only an Association Admin can invite you as one again. Open invitations you sent for this role, or for the first Admin of an organization, are cancelled."
                      : "They stay a member of any organization they belong to, with their team roles. Open invitations they sent for this role, or for the first Admin of an organization, are cancelled."}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => remove(row.userId)}>
                    Remove
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </li>
        ))}
      </ul>
      {onlyOne && (
        <p id="last-admin" className="text-sm text-muted-foreground">
          {LAST_ASSOCIATION_ADMIN}
        </p>
      )}
    </div>
  );
}
