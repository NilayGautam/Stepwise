import type { ReactNode } from "react";

import { AppShell } from "@/components/shell/app-shell";
import { requireUser } from "@/server/auth";
import { allowance } from "@/server/quota";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return (
    <AppShell user={{ name: user.name, email: user.email }} allowance={await allowance(user.id)}>
      {children}
    </AppShell>
  );
}
