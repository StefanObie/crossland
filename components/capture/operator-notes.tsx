"use client";

import { useState } from "react";
import { StickyNote } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  describeAnchor,
  type CaptureScreen,
} from "@/lib/capture/operator-note";
import { offlineStore } from "@/lib/offline/app-store";

/**
 * The notes control both capture screens carry: a button that opens a
 * free-text note, tied to the screen's current `anchor` — the seq or
 * position of its latest active capture, 0 before the first one.
 *
 * Notes are add-only. There is no edit or delete affordance here because
 * there is no edit or delete at all — an operator who got a note wrong
 * writes another one, and reconciliation reads both in order.
 */
export function OperatorNotes({
  leagueId,
  runHeat,
  screen,
  anchor,
}: {
  leagueId: number;
  runHeat: number;
  screen: CaptureScreen;
  anchor: number;
}) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    const text = body.trim();
    if (text === "") return;
    setSaving(true);
    try {
      // On the phone first, so a note written with no signal is safe by the
      // time the dialog closes (ADR 0011).
      await offlineStore.notes.add({
        leagueId,
        runHeat,
        screen,
        anchor,
        body: text,
      });
      setBody("");
      setOpen(false);
      toast.success(`Note saved at ${describeAnchor(screen, anchor)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="lg"
        className="h-12 w-full max-w-sm text-base"
        onClick={() => setOpen(true)}
        suppressHydrationWarning
      >
        <StickyNote className="mr-2 size-4" />
        Add note
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setBody("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a note</DialogTitle>
            <DialogDescription>
              This note will be tied to {describeAnchor(screen, anchor)}. Notes
              can&rsquo;t be edited or deleted; to correct one, add another.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            autoFocus
            placeholder="What happened?"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => void handleSave()}
              disabled={saving || body.trim() === ""}
            >
              {saving ? "Saving…" : "Save note"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
