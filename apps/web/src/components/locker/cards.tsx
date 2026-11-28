"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarClock, Folder, GripVertical } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";

import type { DragData } from "@/components/shell/locker-dnd";
import { useNewLab } from "@/components/shell/new-lab-context";
import type { FolderItem, LabItem } from "@/lib/locker-types";
import { Badge } from "@/components/ui/badge";
import { dueLabel } from "@/lib/due";
import { formatMinutes } from "@/lib/lab-time";
import { STATUS_LABEL } from "@/lib/status";
import { cn, pluralize, timeAgo } from "@/lib/utils";

import { ItemMenu } from "./item-menu";
import { StatusBadge } from "./status-badge";

/**
 * Cards drag with a mouse or finger anywhere on them; keyboard and screen-reader users reorder
 * with the labelled handle (the card itself stays a plain container, not a giant button).
 */
function useItemSortable(data: DragData & { kind: "lab" | "folder" }) {
  const sortable = useSortable({ id: `${data.kind}:${data.id}`, data });
  const { onPointerDown, onTouchStart, onKeyDown } = (sortable.listeners ?? {}) as Record<
    string,
    ((event: unknown) => void) | undefined
  >;
  return {
    ...sortable,
    pointer: { onPointerDown, onTouchStart },
    handle: { ...sortable.attributes, onKeyDown, ref: sortable.setActivatorNodeRef },
    style: {
      transform: CSS.Translate.toString(sortable.transform),
      transition: sortable.transition,
    },
  };
}

function DragHandle({
  name,
  handle,
}: {
  name: string;
  handle: ReturnType<typeof useItemSortable>["handle"];
}) {
  return (
    <button
      type="button"
      {...handle}
      aria-label={`Reorder ${name}`}
      className="absolute left-1 top-1/2 grid size-6 -translate-y-1/2 cursor-grab place-items-center rounded text-ink-faint opacity-0 transition-opacity hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:hidden"
    >
      <GripVertical className="size-3.5" />
    </button>
  );
}

export function FolderTile({
  folder,
  container,
}: {
  folder: FolderItem;
  container: string | null;
}) {
  const { setNodeRef, pointer, handle, style, isDragging, isOver, active } = useItemSortable({
    kind: "folder",
    id: folder.id,
    name: folder.name,
    container,
  });
  const labOver = isOver && (active?.data.current as DragData | undefined)?.kind === "lab";
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...pointer}
      className={cn(
        "group relative rounded-sm border border-line-strong bg-surface transition-[border-color,opacity] hover:border-ink",
        isDragging && "opacity-40",
        labOver && "border-ink bg-surface-sunken",
      )}
    >
      <Link
        href={`/locker/${folder.id}`}
        aria-label={`${folder.name}, folder, ${pluralize(folder.labCount, "lab")}`}
        className="flex items-center gap-3 rounded-sm p-3.5 pr-11 focus-visible:outline-offset-[-2px]"
        draggable={false}
      >
        <span
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-sm bg-surface-sunken text-ink-muted transition-colors",
            labOver && "bg-ink text-paper",
          )}
        >
          <Folder className="size-[18px]" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-lead font-bold text-ink">{folder.name}</span>
          <span className="block text-caption text-ink-faint">
            {labOver ? "Drop to move here" : pluralize(folder.labCount, "lab")}
          </span>
        </span>
      </Link>
      <DragHandle name={folder.name} handle={handle} />
      <ItemMenu
        item={{ type: "folder", id: folder.id }}
        name={folder.name}
        container={container}
        className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
      />
    </div>
  );
}

export function LabCard({ lab, container }: { lab: LabItem; container: string | null }) {
  const newLab = useNewLab();
  const { setNodeRef, pointer, handle, style, isDragging } = useItemSortable({
    kind: "lab",
    id: lab.id,
    name: lab.name,
    container,
  });
  const needsStart = lab.status === "needs_start";

  const pct = lab.progress.total ? (lab.progress.done / lab.progress.total) * 100 : 0;
  const finished = lab.status === "finished";

  const body = (
    <>
      <div className="flex items-center justify-between gap-2 pr-8">
        <StatusBadge status={lab.status} />
        {lab.due && !finished ? (
          <DueBadge at={lab.due.at} />
        ) : (
          <span className="font-mono text-micro uppercase tracking-wider text-ink-faint">
            {lab.format}
          </span>
        )}
      </div>
      <div className="mt-4 min-h-[60px]">
        <h3 className="line-clamp-2 font-display text-title leading-[1.15] text-ink">
          {/* Progress is a highlighter stroke across the name, as long as the share done. */}
          <span
            className="bg-no-repeat [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
            style={{
              backgroundImage: finished ? undefined : "linear-gradient(var(--hl), var(--hl))",
              backgroundSize: `${pct}% 100%`,
            }}
          >
            {lab.name}
          </span>
        </h3>
        {lab.title && lab.title !== lab.name ? (
          <p className="mt-1 line-clamp-1 text-caption text-ink-faint">{lab.title}</p>
        ) : null}
      </div>
      <div className="mt-5 flex justify-between gap-3 border-t border-line pt-3 text-caption text-ink-muted">
        {needsStart ? (
          <span className="font-semibold text-pen underline">Choose how to prepare it</span>
        ) : (
          <span className="tabular">
            {lab.progress.total
              ? `${lab.progress.done} of ${lab.progress.total} steps`
              : "Preparing steps"}
            {lab.progress.minutesLeft && lab.progress.done < lab.progress.total
              ? ` · ${formatMinutes(lab.progress.minutesLeft)} left`
              : ""}
          </span>
        )}
        <span className="shrink-0">{timeAgo(lab.updatedAt)}</span>
      </div>
    </>
  );

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...pointer}
      className={cn(
        "group relative rounded-sm border border-line-strong bg-surface transition-[border-color,opacity] hover:border-ink",
        isDragging && "opacity-40",
      )}
    >
      {needsStart ? (
        <button
          type="button"
          onClick={() => newLab.open({ folderId: container, resumeLabId: lab.id })}
          aria-label={`${lab.name}, ${STATUS_LABEL[lab.status]}`}
          className="block w-full rounded-sm p-4 text-left focus-visible:outline-offset-[-2px]"
        >
          {body}
        </button>
      ) : (
        <Link
          href={`/labs/${lab.id}`}
          aria-label={`${lab.name}, ${STATUS_LABEL[lab.status]}${
            lab.progress.total ? `, ${lab.progress.done} of ${lab.progress.total} steps` : ""
          }${lab.progress.minutesLeft && lab.progress.done < lab.progress.total ? `, ${formatMinutes(lab.progress.minutesLeft)} left` : ""}`}
          className="block rounded-sm p-4 focus-visible:outline-offset-[-2px]"
          draggable={false}
        >
          {body}
        </Link>
      )}
      <DragHandle name={lab.name} handle={handle} />
      <ItemMenu
        item={{ type: "lab", id: lab.id }}
        name={lab.name}
        container={container}
        due={lab.due}
        className="absolute right-2.5 top-3 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
      />
    </div>
  );
}

const noop = () => () => undefined;

/** The due date, relative to now. Rendered in the browser only: it depends on the clock and
 * the viewer's time zone, which the server doesn't know. */
function DueBadge({ at }: { at: string }) {
  const client = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  if (!client) return <span className="h-6" aria-hidden="true" />;
  const label = dueLabel(at);
  return (
    <Badge
      tone={label.tone === "overdue" ? "danger" : label.tone === "soon" ? "warning" : "neutral"}
    >
      <CalendarClock />
      {label.text}
    </Badge>
  );
}
