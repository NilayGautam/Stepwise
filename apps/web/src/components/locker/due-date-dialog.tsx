"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import { toInputs } from "@/lib/due";

/** Set, change or remove a lab's due date, with an optional reminder email the day before. */
export function DueDateDialog({
  labId,
  name,
  due,
  open,
  onOpenChange,
}: {
  labId: string;
  name: string;
  due: { at: string; remind: boolean } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? (
          <DueForm labId={labId} name={name} due={due} onDone={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DueForm({
  labId,
  name,
  due,
  onDone,
}: {
  labId: string;
  name: string;
  due: { at: string; remind: boolean } | null;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const initial = toInputs(due?.at ?? null);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [remind, setRemind] = useState(due?.remind ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(at: string | null) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/labs/${labId}`, {
        method: "PATCH",
        body: {
          due: {
            at,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            remind,
          },
        },
      });
      await qc.invalidateQueries({ queryKey: ["locker"] });
      toast.success(at ? "Due date saved" : "Due date removed");
      onDone();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        const at = new Date(`${date}T${time || "23:59"}`);
        if (Number.isNaN(at.getTime())) {
          setError("Pick a date.");
          return;
        }
        void save(at.toISOString());
      }}
    >
      <DialogHeader title="Due date" description={`When "${name}" has to be handed in.`} />
      <FormError message={error} />
      <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-3">
        <Field label="Date" htmlFor="due-date">
          <Input
            id="due-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
            className="h-10"
          />
        </Field>
        <Field label="Time" htmlFor="due-time">
          <Input
            id="due-time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="h-10"
          />
        </Field>
      </div>
      <label className="flex items-center gap-2.5 text-body text-ink">
        <Checkbox checked={remind} onCheckedChange={(v) => setRemind(v === true)} />
        Email me a reminder the day before
      </label>
      <DialogFooter className={due ? "sm:justify-between" : undefined}>
        {due ? (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void save(null)}>
            Remove due date
          </Button>
        ) : null}
        <Button type="submit" loading={busy}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
