import type { Metadata } from "next";

import { LockerView } from "@/components/locker/locker-view";
import { requireUser } from "@/server/auth";
import { listFolder } from "@/server/locker";

export const metadata: Metadata = { title: "Lab Locker" };

export default async function LockerPage() {
  const user = await requireUser();
  const initial = await listFolder(user.id, null);
  return <LockerView folderId={null} initial={initial} />;
}
