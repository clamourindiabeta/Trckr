"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ExtraordinaryMilestoneModal } from "./extraordinary-milestone-modal";

export interface LogBigWinDialogProps {
  open: boolean;
  onClose: () => void;
  onFeedback?: (message: string) => void;
}

export function LogBigWinDialog({
  open,
  onClose,
  onFeedback,
}: LogBigWinDialogProps) {
  const [title, setTitle] = useState("");
  const [activeWin, setActiveWin] = useState<{ id: string; title: string } | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = title.trim();
    if (!cleaned) return;
    setActiveWin({
      id: `big-win-${Date.now()}`,
      title: cleaned,
    });
    setTitle("");
    onClose();
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        variant="dialog"
        title="Log a big win"
        description="Record an extraordinary, life-defining moment worthy of pausing to celebrate."
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            id="big-win-title"
            label="What extraordinary milestone did you reach?"
            placeholder="e.g. Raised our first startup round"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!title.trim()}>
              Celebrate this win
            </Button>
          </div>
        </form>
      </Dialog>

      <ExtraordinaryMilestoneModal
        open={Boolean(activeWin)}
        milestoneId={activeWin?.id ?? ""}
        milestoneTitle={activeWin?.title ?? ""}
        onClose={() => setActiveWin(null)}
        onActionFeedback={onFeedback}
      />
    </>
  );
}
