"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Folder, Inbox } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api, errorMessage, keys } from "@/lib/api";
import type { FolderNode, ItemRef } from "@/lib/locker-types";
import { cn } from "@/lib/utils";

import { useMove } from "./use-move";

export function NameDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  initial = "",
  submitLabel,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  label: string;
  initial?: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setName(initial);
          setError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent {...(description ? {} : { "aria-describedby": undefined })}>
        <DialogHeader title={title} description={description} />
        <form
          className="grid gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) {
              setError("Give it a name.");
              return;
            }
            setSaving(true);
            try {
              await onSubmit(name.trim());
              onOpenChange(false);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setSaving(false);
            }
          }}
        >
          <Field label={label} htmlFor="item-name" error={error}>
            <Input
              id="item-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              aria-invalid={Boolean(error)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewFolderDialog({
  open,
  onOpenChange,
  parentId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parentId: string | null;
}) {
  const qc = useQueryClient();
  return (
    <NameDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New folder"
      description="Use folders for classes, lab courses, or semesters. You can rearrange them any time."
      label="Folder name"
      submitLabel="Create folder"
      onSubmit={async (name) => {
        await api("/api/folders", { body: { parentId, name } });
        await Promise.all([
          qc.invalidateQueries({ queryKey: keys.locker(parentId) }),
          qc.invalidateQueries({ queryKey: keys.tree }),
        ]);
        toast.success(`Created "${name}"`);
      }}
    />
  );
}

export function RenameDialog({
  item,
  name,
  open,
  onOpenChange,
}: {
  item: ItemRef;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  return (
    <NameDialog
      open={open}
      onOpenChange={onOpenChange}
      title={item.type === "lab" ? "Rename lab" : "Rename folder"}
      label="Name"
      initial={name}
      submitLabel="Save"
      onSubmit={async (next) => {
        if (item.type === "lab")
          await api(`/api/labs/${item.id}`, { method: "PATCH", body: { name: next } });
        else await api(`/api/folders/${item.id}`, { method: "PATCH", body: { name: next } });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["locker"] }),
          qc.invalidateQueries({ queryKey: keys.tree }),
          qc.invalidateQueries({ queryKey: ["lab"] }),
        ]);
      }}
    />
  );
}

/** Keyboard- and screen-reader-friendly alternative to drag and drop. */
export function MoveDialog({
  item,
  name,
  from,
  open,
  onOpenChange,
}: {
  item: ItemRef;
  name: string;
  from: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const move = useMove();
  const [target, setTarget] = useState<string | null>(from);
  const { data } = useQuery({
    queryKey: keys.tree,
    queryFn: () => api<{ folders: FolderNode[] }>("/api/locker/tree"),
    enabled: open,
  });
  const rows = useMemo(() => {
    const folders = data?.folders ?? [];
    const blocked = new Set<string>();
    if (item.type === "folder") {
      blocked.add(item.id);
      let grew = true;
      while (grew) {
        grew = false;
        for (const f of folders) {
          if (f.parentId && blocked.has(f.parentId) && !blocked.has(f.id)) {
            blocked.add(f.id);
            grew = true;
          }
        }
      }
    }
    const out: { id: string; name: string; depth: number; disabled: boolean }[] = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const f of folders.filter((x) => x.parentId === parentId)) {
        out.push({ id: f.id, name: f.name, depth, disabled: blocked.has(f.id) });
        walk(f.id, depth + 1);
      }
    };
    walk(null, 1);
    return out;
  }, [data, item]);
  const mutation = useMutation({
    mutationFn: () => move(item, from, { folderId: target }),
    onSuccess: () => onOpenChange(false),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setTarget(from);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader title={`Move "${name}"`} description="Choose where it should live." />
        <div
          role="radiogroup"
          aria-label="Destination"
          className="-mx-1 max-h-72 overflow-y-auto rounded-sm border border-line bg-surface-sunken/50 p-1"
        >
          {[
            { id: null as string | null, name: "Lab Locker", depth: 0, disabled: false },
            ...rows,
          ].map((row) => (
            <button
              key={row.id ?? "root"}
              type="button"
              role="radio"
              aria-checked={target === row.id}
              disabled={row.disabled}
              onClick={() => setTarget(row.id)}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-sm pr-2.5 text-left text-small transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                target === row.id ? "bg-ink text-paper" : "hover:bg-surface",
              )}
              style={{ paddingLeft: 10 + row.depth * 16 }}
            >
              {row.id === null ? <Inbox className="size-4" /> : <Folder className="size-4" />}
              <span className="flex-1 truncate">{row.name}</span>
              {row.id === from ? (
                <span className="text-caption text-ink-faint">Current</span>
              ) : null}
              {target === row.id ? <Check className="size-4" /> : null}
            </button>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
            disabled={target === from}
          >
            Move here
            <ChevronRight />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
