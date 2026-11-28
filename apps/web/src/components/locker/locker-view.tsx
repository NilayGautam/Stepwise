"use client";

import { useDroppable } from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext } from "@dnd-kit/sortable";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FilePlus2, FolderPlus, Inbox, Upload } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import type { DragData } from "@/components/shell/locker-dnd";
import { useNewLab } from "@/components/shell/new-lab-context";
import { Button } from "@/components/ui/button";
import { api, keys } from "@/lib/api";
import type { LockerListing } from "@/lib/locker-types";
import { cn } from "@/lib/utils";

import { FolderTile, LabCard } from "./cards";
import { NewFolderDialog } from "./dialogs";
import { ItemMenu } from "./item-menu";

function Crumb({
  folderId,
  label,
  current,
}: {
  folderId: string | null;
  label: string;
  current: boolean;
}) {
  const data: DragData = { kind: "into", folderId, label };
  const { setNodeRef, isOver } = useDroppable({
    id: `crumb:${folderId ?? "root"}`,
    data,
    disabled: current,
  });
  const className = cn(
    "rounded-sm px-1.5 py-0.5 transition-colors",
    current ? "font-medium text-ink" : "text-ink-muted hover:text-ink",
    isOver && "bg-ink text-paper",
  );
  return current ? (
    <span ref={setNodeRef} className={className} aria-current="page">
      {label}
    </span>
  ) : (
    <Link
      ref={setNodeRef}
      href={folderId ? `/locker/${folderId}` : "/locker"}
      className={className}
    >
      {label}
    </Link>
  );
}

export function LockerView({
  folderId,
  initial,
}: {
  folderId: string | null;
  initial: LockerListing;
}) {
  const newLab = useNewLab();
  const [creatingFolder, setCreatingFolder] = useState(false);
  const { data } = useQuery({
    queryKey: keys.locker(folderId),
    queryFn: () => api<LockerListing>(`/api/locker${folderId ? `?folder=${folderId}` : ""}`),
    initialData: initial,
    refetchInterval: (q) =>
      q.state.data?.labs.some((l) => l.status === "processing") ? 4000 : false,
  });

  const title = data.folder?.name ?? "Lab Locker";
  const empty = data.folders.length === 0 && data.labs.length === 0;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-8 sm:pt-8">
      <nav
        aria-label="Breadcrumb"
        className={cn(
          "-ml-1.5 flex flex-wrap items-center gap-0.5 text-small",
          !folderId && "hidden",
        )}
      >
        <Crumb folderId={null} label="Lab Locker" current={!folderId} />
        {data.breadcrumbs.map((b, i) => (
          <span key={b.id} className="flex items-center gap-0.5">
            <ChevronRight className="size-3.5 text-ink-faint" />
            <Crumb folderId={b.id} label={b.name} current={i === data.breadcrumbs.length - 1} />
          </span>
        ))}
      </nav>

      <div className={cn("flex flex-wrap items-end justify-between gap-4", folderId && "mt-3")}>
        <div className="flex min-w-0 items-center gap-1.5">
          <h1 className="truncate font-display text-page leading-none">{title}</h1>
          {data.folder ? (
            <ItemMenu
              item={{ type: "folder", id: data.folder.id }}
              name={data.folder.name}
              container={data.breadcrumbs.at(-2)?.id ?? null}
            />
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setCreatingFolder(true)}>
            <FolderPlus />
            New folder
          </Button>
          <Button onClick={() => newLab.open({ folderId })}>
            <FilePlus2 />
            New lab
          </Button>
        </div>
      </div>

      {empty ? (
        <EmptyState
          inFolder={Boolean(folderId)}
          onUpload={() => newLab.open({ folderId })}
          onFolder={() => setCreatingFolder(true)}
        />
      ) : (
        <div className="mt-8 grid gap-10">
          {data.folders.length ? (
            <section aria-labelledby="folders-heading">
              <h2 id="folders-heading" className="mb-3 text-caption font-medium text-ink-muted">
                Folders
              </h2>
              <SortableContext
                items={data.folders.map((f) => `folder:${f.id}`)}
                strategy={rectSortingStrategy}
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {data.folders.map((f) => (
                    <FolderTile key={f.id} folder={f} container={folderId} />
                  ))}
                </div>
              </SortableContext>
            </section>
          ) : null}
          {data.labs.length ? (
            <section aria-labelledby="labs-heading">
              <h2 id="labs-heading" className="mb-3 text-caption font-medium text-ink-muted">
                Labs
              </h2>
              <SortableContext
                items={data.labs.map((l) => `lab:${l.id}`)}
                strategy={rectSortingStrategy}
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {data.labs.map((l) => (
                    <LabCard key={l.id} lab={l} container={folderId} />
                  ))}
                </div>
              </SortableContext>
            </section>
          ) : folderId ? null : (
            <LabsEmptyHint onUpload={() => newLab.open({ folderId })} />
          )}
        </div>
      )}
      <NewFolderDialog open={creatingFolder} onOpenChange={setCreatingFolder} parentId={folderId} />
    </div>
  );
}

function LabsEmptyHint({ onUpload }: { onUpload: () => void }) {
  return (
    <button
      type="button"
      onClick={onUpload}
      className="flex items-center gap-3 rounded-sm border border-dashed border-line-strong p-4 text-left text-small text-ink-muted transition-colors hover:border-ink hover:text-ink"
    >
      <Upload className="size-4" />
      Upload a lab manual to start a lab here.
    </button>
  );
}

function EmptyState({
  inFolder,
  onUpload,
  onFolder,
}: {
  inFolder: boolean;
  onUpload: () => void;
  onFolder: () => void;
}) {
  return (
    <div className="mt-10 grid place-items-center rounded-sm border border-dashed border-line-strong bg-surface px-6 py-16 text-center">
      <span className="grid size-12 place-items-center rounded-sm bg-surface-sunken text-ink">
        <Inbox className="size-6" />
      </span>
      <h2 className="mt-5 text-lead font-semibold tracking-[-0.01em]">
        {inFolder ? "This folder is empty" : "Your Lab Locker is ready"}
      </h2>
      <p className="mt-2 max-w-sm text-body leading-relaxed text-ink-muted">
        {inFolder
          ? "Upload a manual here, or drag labs in from elsewhere."
          : "Upload your first lab manual. If you like, add a folder for each class first. You can rearrange everything later."}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button onClick={onUpload}>
          <Upload />
          Upload a manual
        </Button>
        {inFolder ? null : (
          <Button variant="secondary" onClick={onFolder}>
            <FolderPlus />
            New folder
          </Button>
        )}
      </div>
    </div>
  );
}
