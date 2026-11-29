import type { ReactNode } from "react";

import { GuestBar } from "@/components/rooms/guest-bar";
import { LabAccessProvider } from "@/components/runner/lab-access";
import { OfflineCache } from "@/components/runner/offline-cache";
import { AppShell } from "@/components/shell/app-shell";
import { pageActor } from "@/server/access";
import { allowance } from "@/server/quota";

/**
 * A lab opens for its owner inside the app shell, or on its own for a computer that joined the
 * lab's room with a room code.
 */
export default async function LabLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ labId: string }>;
}) {
  const { labId } = await params;
  const actor = await pageActor(labId);
  if (actor.guest) {
    return (
      <div data-room-guest="">
        <GuestBar />
        {/* The owner's view gets its main landmark from the app shell. */}
        <main>
          <LabAccessProvider guest>{children}</LabAccessProvider>
        </main>
      </div>
    );
  }
  return (
    <AppShell user={actor.user} allowance={await allowance(actor.userId)}>
      <OfflineCache />
      <LabAccessProvider guest={false}>{children}</LabAccessProvider>
    </AppShell>
  );
}
