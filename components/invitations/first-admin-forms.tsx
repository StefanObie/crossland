"use client";

import {
  startTransition,
  useActionState,
  useId,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { toast } from "sonner";

import {
  addOrganization,
  inviteFirstAdminAgain,
} from "@/lib/invitations/actions";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const OWN_EMAIL_HINT =
  "With your own email, you become its Admin at once and no invitation is sent.";

/** Adds an Organization to the Association, with its name and the email of its
 * first Admin. */
export function AddOrganizationForm({
  associationId,
}: {
  associationId: number;
}) {
  const id = useId();
  const [state, formAction, pending] = useActionState(
    addOrganization.bind(null, associationId),
    {},
  );

  // React empties a form after its `action` has run. Calling the action from
  // here instead keeps what was filled in when the attempt is refused.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <form action={formAction} onSubmit={submit}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input id={`${id}-name`} name="name" required autoComplete="off" />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-email`}>
            Email of its first Admin
          </FieldLabel>
          <Input id={`${id}-email`} name="email" type="email" required />
          <FieldDescription>{OWN_EMAIL_HINT}</FieldDescription>
        </Field>
        {state.error && (
          <Field data-invalid>
            <FieldError>{state.error}</FieldError>
          </Field>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add organization"}
        </Button>
      </FieldGroup>
    </form>
  );
}

/** Sends the Invitation again for an Organization without an Admin, behind a
 * button because a list can have several of them. */
export function InviteFirstAdminAgain({
  associationId,
  organizationId,
  organizationName,
  lastEmail,
}: {
  associationId: number;
  organizationId: number;
  organizationName: string;
  /** Who the open Invitation went to, if there is one. */
  lastEmail: string | null;
}) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startSending] = useTransition();

  function send(formData: FormData) {
    startSending(async () => {
      const result = await inviteFirstAdminAgain(
        associationId,
        organizationId,
        formData,
      );
      setError(result.error);
      if (result.error) return;
      setIsOpen(false);
      toast.success(
        result.sentTo
          ? `Invitation sent to ${result.sentTo}.`
          : `You are now the Admin of ${organizationName}.`,
      );
    });
  }

  if (!isOpen) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        aria-label={`${lastEmail ? "Send again" : "Send an invitation"} for ${organizationName}`}
        onClick={() => setIsOpen(true)}
      >
        {lastEmail ? "Send again" : "Send an invitation"}
      </Button>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send(new FormData(event.currentTarget));
      }}
    >
      <Field data-invalid={error !== undefined}>
        <FieldLabel htmlFor={id}>Email of its first Admin</FieldLabel>
        <Input
          id={id}
          name="email"
          type="email"
          required
          defaultValue={lastEmail ?? ""}
          aria-invalid={error !== undefined}
        />
        {error && <FieldError>{error}</FieldError>}
        <FieldDescription>
          {lastEmail && "The link that was sent before stops working. "}
          {OWN_EMAIL_HINT}
        </FieldDescription>
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Sending…" : "Send invitation"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              setIsOpen(false);
              setError(undefined);
            }}
          >
            Close
          </Button>
        </div>
      </Field>
    </form>
  );
}
