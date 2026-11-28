"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  Copy,
  CopyPlus,
  FolderInput,
  FolderOpen,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api, errorMessage, keys } from "@/lib/api";
import type { ItemRef } from "@/lib/locker-types";
import { cn } from "@/lib/utils";

import { MoveDialog, RenameDialog } from "./dialogs";
import { DueDateDialog } from "./due-date-dialog";

export function ItemMenu({
  item,
  name,
  container,
  className,
  due,
}: {
  item: ItemRef;
  name: string;
  container: string | null;
  className?: string;
  /** A lab's due date; labs show a "Due date" action. */
  due?: { at: string; remind: boolean } | null;
}) {
  const qc = useQueryClient();
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [moving, setMoving] = useState(false);
  const [dating, setDating] = useState(false);

  async function trash() {
    const path = item.type === "lab" ? `/api/labs/${item.id}` : `/api/folders/${item.id}`;
    try {
      await api(path, { method: "DELETE" });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["locker"] }),
        qc.invalidateQueries({ queryKey: keys.tree }),
      ]);
      toast(`Moved "${name}" to Trash`, {
        action: {
          label: "Undo",
          onClick: () => {
            void (async () => {
              await api("/api/trash/restore", { body: item });
              await Promise.all([
                qc.invalidateQueries({ queryKey: ["locker"] }),
                qc.invalidateQueries({ queryKey: keys.tree }),
              ]);
            })();
          },
        },
      });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  async function duplicate(withAnswers: boolean) {
    try {
      const { labId } = await api<{ labId: string }>(`/api/labs/${item.id}/duplicate`, {
        body: { withAnswers },
      });
      await qc.invalidateQueries({ queryKey: ["locker"] });
      toast.success(withAnswers ? "Copied with answers" : "Made a blank copy", {
        action: { label: "Open", onClick: () => router.push(`/labs/${labId}`) },
      });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Actions for ${name}`}
          className={cn(
            "grid size-8 place-items-center rounded-sm text-ink-faint transition-colors hover:bg-surface-sunken hover:text-ink data-[state=open]:bg-surface-sunken data-[state=open]:text-ink",
            className,
          )}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem
            onSelect={() =>
              router.push(item.type === "lab" ? `/labs/${item.id}` : `/locker/${item.id}`)
            }
          >
            <FolderOpen />
            Open
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Pencil />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setMoving(true)}>
            <FolderInput />
            Move to…
          </DropdownMenuItem>
          {item.type === "lab" ? (
            <DropdownMenuItem onSelect={() => setDating(true)}>
              <CalendarClock />
              {due ? "Change due date…" : "Set due date…"}
            </DropdownMenuItem>
          ) : null}
          {item.type === "lab" ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Copy />
                Duplicate
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem onSelect={() => void duplicate(false)}>
                  <Copy />
                  Blank copy
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void duplicate(true)}>
                  <CopyPlus />
                  Copy with answers
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive onSelect={() => void trash()}>
            <Trash2 />
            Move to Trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameDialog item={item} name={name} open={renaming} onOpenChange={setRenaming} />
      <MoveDialog item={item} name={name} from={container} open={moving} onOpenChange={setMoving} />
      {item.type === "lab" ? (
        <DueDateDialog
          labId={item.id}
          name={name}
          due={due ?? null}
          open={dating}
          onOpenChange={setDating}
        />
      ) : null}
    </>
  );
}
