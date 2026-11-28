"use client";

import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, Folder } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { useMove } from "@/components/locker/use-move";
import { keys } from "@/lib/api";
import type { LockerListing } from "@/lib/locker-types";

/** What an item being dragged, or a drop target, carries in its dnd-kit ``data``. */
export type DragData =
  | { kind: "lab"; id: string; name: string; container: string | null }
  | { kind: "folder"; id: string; name: string; container: string | null }
  | { kind: "into"; folderId: string | null; label: string };

const collision: CollisionDetection = (args) => {
  const pointer = pointerWithin(args);
  return pointer.length ? pointer : closestCenter(args);
};

export function LockerDnd({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const move = useMove();
  const [active, setActive] = useState<DragData | null>(null);
  // A stable id keeps dnd-kit's accessibility ids identical on server and client (no hydration
  // mismatch).
  const dndId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragStart(event: DragStartEvent) {
    setActive((event.active.data.current as DragData | undefined) ?? null);
  }

  function onDragEnd(event: DragEndEvent) {
    setActive(null);
    const a = event.active.data.current as DragData | undefined;
    const o = event.over?.data.current as DragData | undefined;
    if (!a || !o || a.kind === "into") return;
    const item = { type: a.kind, id: a.id };

    // Dropped on a folder in the sidebar or breadcrumbs, or a lab dropped on a folder tile.
    const intoFolder =
      o.kind === "into" ? o.folderId : a.kind === "lab" && o.kind === "folder" ? o.id : undefined;
    if (intoFolder !== undefined) {
      if (intoFolder === a.container || (a.kind === "folder" && intoFolder === a.id)) return;
      void move(item, a.container, { folderId: intoFolder });
      return;
    }

    // Reorder within the same grid.
    if (o.kind !== a.kind || o.container !== a.container || o.id === a.id) return;
    const listing = qc.getQueryData<LockerListing>(keys.locker(a.container));
    if (!listing) return;
    const list = a.kind === "lab" ? listing.labs : listing.folders;
    const from = list.findIndex((x) => x.id === a.id);
    const to = list.findIndex((x) => x.id === o.id);
    if (from < 0 || to < 0) return;
    const reordered = arrayMove([...list], from, to);
    const index = reordered.findIndex((x) => x.id === a.id);
    void move(
      item,
      a.container,
      {
        folderId: a.container,
        afterId: reordered[index - 1]?.id ?? null,
        beforeId: reordered[index + 1]?.id ?? null,
      },
      (l) =>
        a.kind === "lab"
          ? { ...l, labs: reordered as LockerListing["labs"] }
          : { ...l, folders: reordered as LockerListing["folders"] },
    );
  }

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActive(null)}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            "To pick up an item, press space or enter. Use the arrow keys to move it, then press space or enter to drop it, or escape to cancel.",
        },
      }}
    >
      {children}
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }}>
        {active && active.kind !== "into" ? (
          <div className="flex max-w-64 cursor-grabbing items-center gap-2 rounded-sm border border-line bg-surface-raised px-3 py-2 text-small font-medium">
            {active.kind === "lab" ? (
              <FileText className="size-4 text-ink-muted" />
            ) : (
              <Folder className="size-4 text-ink-muted" />
            )}
            <span className="truncate">{active.name}</span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
