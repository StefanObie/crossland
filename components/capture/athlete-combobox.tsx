"use client";

import { useId, useMemo, useState } from "react";
import { ChevronsUpDownIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface AthleteOption {
  athleteNo: number;
  fullName: string;
  /** Marked in the list: assigning them makes a Late entry. */
  notOnStartList?: boolean;
}

/**
 * Athlete number or name search (§4.5's "reassign athlete by number or name
 * search"). Searches every athlete of the Organization, not just this heat's
 * roster — an athlete can be reassigned in from wherever they actually ran,
 * or from off the Start list.
 */
export function AthleteCombobox({
  options,
  value,
  onSelect,
}: {
  options: AthleteOption[];
  value: AthleteOption | null;
  onSelect: (athlete: AthleteOption) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();

  const sorted = useMemo(
    () => [...options].sort((a, b) => a.athleteNo - b.athleteNo),
    [options],
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          className="h-8 w-full justify-between px-2 font-normal"
        >
          <span className="truncate">
            {value ? `${value.athleteNo} ${value.fullName}` : "—"}
          </span>
          <ChevronsUpDownIcon className="ml-1 size-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent id={listId} className="w-72 p-0">
        <Command
          filter={(itemValue, search) =>
            itemValue.toLowerCase().includes(search.toLowerCase()) ? 1 : 0
          }
        >
          <CommandInput placeholder="Athlete number or name…" />
          <CommandList>
            <CommandEmpty>No athlete found.</CommandEmpty>
            <CommandGroup>
              {sorted.map((athlete) => (
                <CommandItem
                  key={athlete.athleteNo}
                  value={`${athlete.athleteNo} ${athlete.fullName}`}
                  onSelect={() => {
                    onSelect(athlete);
                    setOpen(false);
                  }}
                  className={cn(
                    value?.athleteNo === athlete.athleteNo && "bg-accent",
                  )}
                >
                  {athlete.athleteNo} {athlete.fullName}
                  {athlete.notOnStartList && (
                    <span className="ml-auto text-xs text-muted-foreground">
                      Not on Start list
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
