"use client";

import { useActionState } from "react";

import {
  createAssociation,
  type CreateAssociationState,
} from "@/lib/associations/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";

const initialState: CreateAssociationState = {};

export function CreateAssociationForm() {
  const [state, formAction, pending] = useActionState(
    createAssociation,
    initialState,
  );

  return (
    <form action={formAction}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="name">Association name</FieldLabel>
          <Input
            id="name"
            name="name"
            required
            placeholder="Gauteng North Biathlon"
          />
        </Field>
        {state.error && (
          <Field data-invalid>
            <FieldError>{state.error}</FieldError>
          </Field>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create association"}
        </Button>
      </FieldGroup>
    </form>
  );
}
