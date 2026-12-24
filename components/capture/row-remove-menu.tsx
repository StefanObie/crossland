"use client";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** A reconciliation row's menu that removes its time, its athlete or both. */
export function RowRemoveMenu({
  onRemoveTime,
  onRemoveAthlete,
  onRemoveRow,
}: {
  onRemoveTime: () => void;
  onRemoveAthlete: () => void;
  onRemoveRow: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm">
          Remove
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onRemoveTime}>Remove time</DropdownMenuItem>
        <DropdownMenuItem onSelect={onRemoveAthlete}>
          Remove athlete
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onRemoveRow}>Remove row</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
