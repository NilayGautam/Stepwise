import type { Metadata } from "next";

import { TrashView } from "@/components/trash/trash-view";
import { requireUser } from "@/server/auth";
import { listTrash } from "@/server/locker";

export const metadata: Metadata = { title: "Trash" };

export default async function TrashPage() {
  const user = await requireUser();
  return <TrashView initial={await listTrash(user.id)} />;
}
