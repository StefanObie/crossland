"use client";

import { useActionState, useState } from "react";

import { createLeague, type CreateLeagueState } from "@/lib/leagues/actions";
import { POOL_LENGTHS } from "@/lib/results/points";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const initialState: CreateLeagueState = {};

/** Creates a League hosted by the Organization, which the user is an Admin of. */
export function CreateLeagueForm({
  organizationId,
}: {
  organizationId: number;
}) {
  const [state, formAction, pending] = useActionState(
    createLeague,
    initialState,
  );
  const [currentYear] = useState(() => new Date().getFullYear());

  return (
    <form action={formAction} className="max-w-sm">
      <FieldGroup>
        <input type="hidden" name="organizationId" value={organizationId} />
        <Field>
          <FieldLabel htmlFor="name">League name</FieldLabel>
          <Input id="name" name="name" required placeholder="GNB League 1" />
        </Field>
        <Field>
          <FieldLabel htmlFor="leagueDate">Date</FieldLabel>
          <Input id="leagueDate" name="leagueDate" type="date" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="season">Season</FieldLabel>
          <Input
            id="season"
            name="season"
            type="number"
            required
            defaultValue={currentYear}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="poolLength">Pool length</FieldLabel>
          <Select name="poolLength" defaultValue="25" required>
            <SelectTrigger id="poolLength" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {POOL_LENGTHS.map((length) => (
                <SelectItem key={length} value={String(length)}>
                  {length} m
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {state.error && (
          <Field data-invalid>
            <FieldError>{state.error}</FieldError>
          </Field>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create league"}
        </Button>
      </FieldGroup>
    </form>
  );
}
