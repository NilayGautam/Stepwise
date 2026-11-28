import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LockerView } from "@/components/locker/locker-view";
import { requireUser } from "@/server/auth";
import { AppError } from "@/server/errors";
import { listFolder } from "@/server/locker";

export const metadata: Metadata = { title: "Lab Locker" };

export default async function FolderPage({ params }: { params: Promise<{ folderId: string }> }) {
  const { folderId } = await params;
  const user = await requireUser();
  const initial = await listFolder(user.id, folderId).catch((error: unknown) => {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  });
  return <LockerView folderId={folderId} initial={initial} />;
}
