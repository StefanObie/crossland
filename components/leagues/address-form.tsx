"use client";

import { useId, useState, useTransition } from "react";

import { changeAddress } from "@/lib/leagues/address-actions";
import {
  addressWithName,
  leagueAddressName,
  leagueNamePart,
  type AddressTarget,
} from "@/lib/leagues/address";
import { normaliseSlug } from "@/lib/results/slug";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/**
 * An Admin changes the address of an Association, Organization or League, and
 * sees the whole new one before saving. The old one forwards, so nothing
 * breaks and it doesn't ask first.
 */
export function AddressForm({
  label,
  target,
}: {
  label: string;
  target: AddressTarget;
}) {
  const id = useId();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string>();

  const current = addressNameNow(target);
  const currentPart =
    target.level === "league" ? leagueNamePart(current) : current;
  const [typed, setTyped] = useState(currentPart);

  const name =
    target.level === "league"
      ? leagueAddressName(typed, target.leagueDate)
      : normaliseSlug(typed);
  const isChanged = typed !== currentPart && name !== "" && name !== current;

  function save() {
    startTransition(async () => {
      const result = await changeAddress(target, name);
      setError(result.error);
    });
  }

  return (
    <form
      className="max-w-xl"
      onSubmit={(event) => {
        event.preventDefault();
        if (isChanged) save();
      }}
    >
      <Field data-invalid={error !== undefined}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setError(undefined);
            }}
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            aria-invalid={error !== undefined}
          />
          {target.level === "league" && (
            <span className="shrink-0 text-sm text-muted-foreground">
              -{target.leagueDate}
            </span>
          )}
          <Button type="submit" disabled={isPending || !isChanged}>
            {isPending ? "Saving…" : "Save"}
          </Button>
        </div>
        {error && <FieldError>{error}</FieldError>}
        <FieldDescription>
          {isChanged ? "New address: " : "Address now: "}
          <span className="font-medium break-all text-foreground">
            {addressWithName(target, isChanged ? name : current)}
          </span>
        </FieldDescription>
        <FieldDescription>
          Links to the old address will still work: they open the same page at
          the new one.
        </FieldDescription>
      </Field>
    </form>
  );
}

function addressNameNow(target: AddressTarget): string {
  switch (target.level) {
    case "association":
      return target.names.association;
    case "organization":
      return target.names.organization;
    case "league":
      return target.names.league;
  }
}
