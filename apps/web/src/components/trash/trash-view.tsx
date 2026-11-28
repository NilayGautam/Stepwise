"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Folder, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { api, errorMessage, keys } from "@/lib/api";
import { timeAgo } from "@/lib/utils";

type Entry = {
  type: "lab" | "folder";
  id: string;
  name: string;
  deletedAt: string;
  purgeAt: string;
  contains: number;
};

const day = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });

export function TrashView({ initial }: { initial: Entry[] }) {
  const qc = useQueryClient();
  const { data: items } = useQuery({
    queryKey: keys.trash,
    queryFn: () => api<{ items: Entry[] }>("/api/trash").then((r) => r.items),
    initialData: initial,
  });
  const [confirm, setConfirm] = useState<Entry | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: keys.trash }),
      qc.invalidateQueries({ queryKey: ["locker"] }),
      qc.invalidateQueries({ queryKey: keys.tree }),
    ]);
  }

  async function restore(entry: Entry) {
    setBusy(entry.id);
    try {
      await api("/api/trash/restore", { body: { type: entry.type, id: entry.id } });
      await refresh();
      toast.success(`Restored "${entry.name}"`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function purge(entry: Entry) {
    setBusy(entry.id);
    try {
      await api("/api/trash/purge", { body: { type: entry.type, id: entry.id } });
      await refresh();
      toast.success(`Deleted "${entry.name}" forever`);
      setConfirm(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 pb-24 pt-6 sm:px-8 sm:pt-8">
      <h1 className="font-display text-page leading-none">Trash</h1>
      <p className="mt-3 text-body text-ink-muted">
        Items stay here for 30 days, then they're deleted for good, including their files.
      </p>
      {items.length === 0 ? (
        <div className="mt-10 grid place-items-center rounded-sm border border-dashed border-line-strong px-6 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-sm bg-surface-sunken text-ink-muted">
            <Trash2 className="size-6" />
          </span>
          <p className="mt-4 text-body font-medium">Trash is empty</p>
          <p className="mt-1 text-small text-ink-muted">Deleted labs and folders show up here.</p>
        </div>
      ) : (
        <ul className="mt-8 divide-y divide-line overflow-hidden rounded-sm border border-line bg-surface">
          {items.map((entry) => (
            <li
              key={`${entry.type}:${entry.id}`}
              className="flex flex-wrap items-center gap-3 px-4 py-3.5"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-sm bg-surface-sunken text-ink-muted">
                {entry.type === "lab" ? (
                  <FileText className="size-[18px]" />
                ) : (
                  <Folder className="size-[18px]" />
                )}
              </span>
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate text-body font-medium">{entry.name}</p>
                <p className="text-caption text-ink-faint">
                  Deleted {timeAgo(entry.deletedAt)}
                  {entry.contains
                    ? ` · ${entry.contains} item${entry.contains === 1 ? "" : "s"} inside`
                    : ""}{" "}
                  · gone {day.format(new Date(entry.purgeAt))}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busy === entry.id && !confirm}
                  onClick={() => void restore(entry)}
                >
                  <RotateCcw />
                  Restore
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirm(entry)}
                  aria-label={`Delete ${entry.name} forever`}
                >
                  <Trash2 />
                  <span className="hidden sm:inline">Delete</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader
            title={`Delete "${confirm?.name ?? ""}" forever?`}
            description="Its answers and downloaded files are deleted too. This can't be undone."
          />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={busy === confirm?.id}
              onClick={() => confirm && void purge(confirm)}
            >
              Delete forever
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
