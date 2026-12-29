"use client";

import { Fragment } from "react";
import Link from "next/link";
import { ChevronDownIcon } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  hasSeveralOrganizations,
  type MyAssociation,
} from "@/lib/associations/memberships";
import type { HeaderLeague } from "@/lib/header/header";
import {
  associationAddress,
  leagueAddress,
  organizationAddress,
} from "@/lib/leagues/address";
import { cn } from "@/lib/utils";

const TRIGGER =
  "flex min-h-11 min-w-0 items-center gap-1 rounded-md px-2 font-medium hover:bg-accent lg:min-h-10";

/**
 * Switches Organization, and leads to creating an Association or to the home
 * page. The Organizations someone can open are under the name of their
 * Association, which is a link too. An only one goes by that name alone.
 */
export function AssociationSwitcher({
  label,
  associations,
  className,
}: {
  label: string;
  associations: MyAssociation[];
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(TRIGGER, className)}>
        <span className="truncate">{label}</span>
        <ChevronDownIcon className="ml-auto size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-[90vw]">
        {associations.map((association) => (
          <Fragment key={association.id}>
            <DropdownMenuItem asChild>
              <Link href={associationAddress(association.addressName)}>
                <span
                  className={cn(
                    "truncate",
                    hasSeveralOrganizations(association) && "font-medium",
                  )}
                >
                  {association.name}
                </span>
              </Link>
            </DropdownMenuItem>
            {hasSeveralOrganizations(association) &&
              association.organizations
                .filter((organization) => organization.canOpen)
                .map((organization) => (
                  <DropdownMenuItem key={organization.id} inset asChild>
                    <Link
                      href={organizationAddress({
                        association: association.addressName,
                        organization: organization.addressName,
                      })}
                    >
                      <span className="truncate">{organization.name}</span>
                    </Link>
                  </DropdownMenuItem>
                ))}
          </Fragment>
        ))}
        {associations.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem asChild>
          <Link href="/associations/new">Create association</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/">Home</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Switches League within an Organization, and offers an Admin a new one. */
export function LeagueSwitcher({
  label,
  options,
  canCreate,
  onCreate,
  className,
}: {
  label: string;
  options: HeaderLeague[];
  canCreate: boolean;
  onCreate: () => void;
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(TRIGGER, className)}>
        <span className="truncate">{label}</span>
        <ChevronDownIcon className="ml-auto size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-[90vw]">
        {options.map((league) => (
          <DropdownMenuItem key={league.id} asChild>
            <Link href={leagueAddress(league.names)}>
              <span className="truncate">{league.name}</span>
            </Link>
          </DropdownMenuItem>
        ))}
        {canCreate && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onCreate}>New league</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
