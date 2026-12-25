"use client";

import { useActionState, type ReactNode } from "react";

import { LEAGUE_ROLES, ROLE_LABEL } from "@/lib/access/roles";
import {
  inviteAssociationAdmin,
  sendInvitation,
  type SendInvitationState,
} from "@/lib/invitations/actions";
import type { OrganizationRef } from "@/lib/members/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs";

/** Invites someone to be an Association Admin. */
export function InviteAssociationAdminForm({
  associationId,
}: {
  associationId: number;
}) {
  return (
    <EmailInvitationForm
      action={inviteAssociationAdmin.bind(null, associationId)}
    />
  );
}

/** Invites someone to an Organization, optionally with a Role on a team. */
export function InviteForm({
  organization,
  leagues = [],
  league,
}: {
  organization: OrganizationRef;
  /** The Leagues it hosts, to choose a team from. */
  leagues?: { id: number; name: string }[];
  /** Invites to this League's team only: the Role is required, and there's
   * no team to choose. */
  league?: { id: number; name: string };
}) {
  return (
    <EmailInvitationForm action={sendInvitation.bind(null, organization)}>
      <Field>
        <FieldLabel htmlFor="role">
          {league ? "Role" : "Role (optional)"}
        </FieldLabel>
        <select
          id="role"
          name="role"
          className={selectClass}
          defaultValue=""
          required={league !== undefined}
        >
          <option value="" disabled={league !== undefined}>
            {league ? "Choose a role" : "No role"}
          </option>
          {LEAGUE_ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABEL[role]}
            </option>
          ))}
        </select>
      </Field>
      {league ? (
        <input type="hidden" name="team" value={league.id} />
      ) : (
        <Field>
          <FieldLabel htmlFor="team">On</FieldLabel>
          <select
            id="team"
            name="team"
            className={selectClass}
            defaultValue="default"
          >
            <option value="default">Default team</option>
            {leagues.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <FieldDescription>
            Only used when you choose a role. They can&apos;t be invited as an
            Organization Admin.
          </FieldDescription>
        </Field>
      )}
    </EmailInvitationForm>
  );
}

/** The email, any other fields as children, and how sending went. */
function EmailInvitationForm({
  action,
  children,
}: {
  action: (
    state: SendInvitationState,
    formData: FormData,
  ) => Promise<SendInvitationState>;
  children?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" required />
        </Field>
        {children}
        {state.error && (
          <Field data-invalid>
            <FieldError>{state.error}</FieldError>
          </Field>
        )}
        {state.sentTo && (
          <p className="text-sm text-muted-foreground">
            Invitation sent to {state.sentTo}.
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send invitation"}
        </Button>
      </FieldGroup>
    </form>
  );
}
