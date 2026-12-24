"use client";

import { startTransition, useActionState, type FormEvent } from "react";

import {
  createAssociation,
  type CreateAssociationState,
} from "@/lib/associations/actions";
import { SPORT_LABELS } from "@/lib/associations/sport";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldContent,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";

const initialState: CreateAssociationState = {};

export function CreateAssociationForm() {
  const [state, formAction, pending] = useActionState(
    createAssociation,
    initialState,
  );
  const { fieldErrors } = state;

  // React empties a form after its `action` has run. Calling the action from
  // here instead keeps what was filled in when the attempt is refused.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }

  // noValidate: the action names everything that is missing at once, where the
  // browser would only point at the first.
  return (
    <form action={formAction} onSubmit={submit} noValidate>
      <FieldGroup>
        <Field data-invalid={fieldErrors?.name ? true : undefined}>
          <FieldLabel htmlFor="name">Association name</FieldLabel>
          <Input
            id="name"
            name="name"
            required
            placeholder="Gauteng North Biathlon"
            aria-invalid={fieldErrors?.name ? true : undefined}
            aria-describedby={fieldErrors?.name ? "name-error" : undefined}
          />
          <FieldError id="name-error">{fieldErrors?.name}</FieldError>
        </Field>
        <FieldSet
          className="gap-3"
          aria-describedby={fieldErrors?.sport ? "sport-error" : undefined}
        >
          <FieldLegend
            variant="label"
            className={fieldErrors?.sport ? "text-destructive" : undefined}
          >
            Sport
          </FieldLegend>
          {Object.entries(SPORT_LABELS).map(([sport, label]) => (
            <FieldLabel key={sport} className="items-center font-normal">
              <input
                type="radio"
                name="sport"
                value={sport}
                required
                className="size-4 accent-primary"
              />
              {label}
            </FieldLabel>
          ))}
          <FieldError id="sport-error">{fieldErrors?.sport}</FieldError>
        </FieldSet>
        <Field
          orientation="horizontal"
          data-invalid={fieldErrors?.responsibility ? true : undefined}
        >
          <Checkbox
            id="responsibility"
            name="responsibility"
            required
            aria-invalid={fieldErrors?.responsibility ? true : undefined}
            aria-describedby={
              fieldErrors?.responsibility ? "responsibility-error" : undefined
            }
          />
          <FieldContent>
            <FieldLabel htmlFor="responsibility" className="font-normal">
              I am responsible for the personal information of this
              association&apos;s athletes.
            </FieldLabel>
            <FieldError id="responsibility-error">
              {fieldErrors?.responsibility}
            </FieldError>
          </FieldContent>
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
