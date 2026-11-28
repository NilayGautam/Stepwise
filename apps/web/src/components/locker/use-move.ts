"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { toast } from "sonner";

import { api, errorMessage, keys } from "@/lib/api";
import type { ItemRef, LockerListing } from "@/lib/locker-types";

/** Move or reorder a locker item, optimistically updating the visible listing. */
export function useMove() {
  const qc = useQueryClient();
  return useCallback(
    async (
      item: ItemRef,
      from: string | null,
      target: { folderId: string | null; afterId?: string | null; beforeId?: string | null },
      optimistic?: (listing: LockerListing) => LockerListing,
    ) => {
      const key = keys.locker(from);
      const previous = qc.getQueryData<LockerListing>(key);
      if (previous) {
        const next =
          optimistic?.(previous) ??
          (from !== target.folderId
            ? {
                ...previous,
                folders: previous.folders.filter(
                  (f) => !(item.type === "folder" && f.id === item.id),
                ),
                labs: previous.labs.filter((l) => !(item.type === "lab" && l.id === item.id)),
              }
            : previous);
        qc.setQueryData(key, next);
      }
      try {
        await api("/api/locker/move", { body: { item, ...target } });
        if (from !== target.folderId) {
          toast.success(item.type === "lab" ? "Lab moved" : "Folder moved");
        }
      } catch (error) {
        if (previous) qc.setQueryData(key, previous);
        toast.error(errorMessage(error));
      } finally {
        void qc.invalidateQueries({ queryKey: ["locker"] });
        void qc.invalidateQueries({ queryKey: keys.tree });
      }
    },
    [qc],
  );
}
