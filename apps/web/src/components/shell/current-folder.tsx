"use client";

import { useParams, usePathname } from "next/navigation";

/** The folder the user is looking at (null for the locker root or non-locker pages). */
export function useCurrentFolderId(): string | null {
  const params = useParams<{ folderId?: string }>();
  const pathname = usePathname();
  if (!pathname.startsWith("/locker")) return null;
  return params.folderId ?? null;
}
