"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
  forgetThisComputer,
  hasUnsentWork,
  UNSENT_MESSAGE,
} from "@/components/runner/offline-cache";
import { api, errorMessage } from "@/lib/api";

/** Shown above a lab opened with a room code: whose computer this is, and how to leave. */
export function GuestBar() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex h-11 items-center gap-3 bg-ink px-3 text-caption text-paper sm:px-5">
      <LogoMark className="size-5" />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-semibold">
          <span className="sm:hidden">Room code</span>
          <span className="hidden sm:inline">Opened with a room code.</span>
        </span>{" "}
        <span className="hidden opacity-75 md:inline">Only this lab is open on this computer.</span>
      </p>
      <Button
        size="sm"
        variant="secondary"
        className="border-paper/40 bg-transparent text-paper hover:border-paper hover:bg-paper/10"
        loading={busy}
        onClick={async () => {
          if (hasUnsentWork()) {
            toast.error(UNSENT_MESSAGE);
            return;
          }
          setBusy(true);
          try {
            await api("/api/rooms/leave", { body: {} });
            await forgetThisComputer();
            window.location.assign("/join");
          } catch (error) {
            toast.error(errorMessage(error));
            setBusy(false);
          }
        }}
      >
        <LogOut />
        Done on this computer
      </Button>
    </div>
  );
}
