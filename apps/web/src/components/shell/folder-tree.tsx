"use client";

import { useDroppable } from "@dnd-kit/core";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Folder, FolderOpen, Inbox } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";

import { api, keys } from "@/lib/api";
import type { FolderNode } from "@/lib/locker-types";
import { cn } from "@/lib/utils";

import type { DragData } from "./locker-dnd";

function DropRow({
  folderId,
  label,
  children,
}: {
  folderId: string | null;
  label: string;
  children: (isOver: boolean) => React.ReactNode;
}) {
  const data: DragData = { kind: "into", folderId, label };
  const { setNodeRef, isOver } = useDroppable({ id: `into:${folderId ?? "root"}`, data });
  return <div ref={setNodeRef}>{children(isOver)}</div>;
}

const rowClass =
  "group flex h-8 items-center gap-2 rounded-sm pr-2 text-caption transition-colors hover:bg-surface-sunken";

export function FolderTree({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { data } = useQuery({
    queryKey: keys.tree,
    queryFn: () => api<{ folders: FolderNode[] }>("/api/locker/tree"),
  });
  const children = useMemo(() => {
    const map = new Map<string | null, FolderNode[]>();
    for (const f of data?.folders ?? []) {
      const list = map.get(f.parentId) ?? [];
      list.push(f);
      map.set(f.parentId, list);
    }
    return map;
  }, [data]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const activeFolder = pathname.startsWith("/locker/") ? pathname.split("/")[2] : null;
  const rootActive = pathname === "/locker";

  function render(parentId: string | null, depth: number): React.ReactNode {
    const list = children.get(parentId) ?? [];
    return list.map((f) => {
      const hasChildren = (children.get(f.id)?.length ?? 0) > 0;
      const open = !collapsed.has(f.id);
      const active = activeFolder === f.id;
      return (
        <div key={f.id}>
          <DropRow folderId={f.id} label={f.name}>
            {(isOver) => (
              <div
                className={cn(
                  rowClass,
                  active && "bg-surface-sunken font-medium text-ink",
                  !active && "text-ink-muted",
                  isOver && "bg-ink text-paper",
                )}
                style={{ paddingLeft: 8 + depth * 14 }}
              >
                <button
                  type="button"
                  aria-label={open ? `Collapse ${f.name}` : `Expand ${f.name}`}
                  className={cn(
                    "grid size-4 place-items-center rounded text-ink-faint transition-transform",
                    !hasChildren && "invisible",
                    open && "rotate-90",
                  )}
                  onClick={() =>
                    setCollapsed((prev) => {
                      const next = new Set(prev);
                      if (next.has(f.id)) next.delete(f.id);
                      else next.add(f.id);
                      return next;
                    })
                  }
                >
                  <ChevronRight className="size-3.5" />
                </button>
                <Link
                  href={`/locker/${f.id}`}
                  onClick={onNavigate}
                  className="flex min-w-0 flex-1 items-center gap-2"
                >
                  {active ? (
                    <FolderOpen className="size-4 shrink-0" />
                  ) : (
                    <Folder className="size-4 shrink-0" />
                  )}
                  <span className="truncate">{f.name}</span>
                </Link>
              </div>
            )}
          </DropRow>
          {hasChildren && open ? render(f.id, depth + 1) : null}
        </div>
      );
    });
  }

  return (
    <nav aria-label="Lab Locker folders" className="grid gap-0.5">
      <DropRow folderId={null} label="Lab Locker">
        {(isOver) => (
          <Link
            href="/locker"
            onClick={onNavigate}
            className={cn(
              rowClass,
              "pl-2",
              rootActive ? "bg-surface-sunken font-medium text-ink" : "text-ink-muted",
              isOver && "bg-ink text-paper",
            )}
          >
            <Inbox className="size-4" />
            Lab Locker
          </Link>
        )}
      </DropRow>
      <div className="grid gap-0.5">{render(null, 1)}</div>
    </nav>
  );
}
