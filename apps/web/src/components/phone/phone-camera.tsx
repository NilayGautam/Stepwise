"use client";

import { Check, Copy, RotateCcw, Smartphone, Unplug } from "lucide-react";
import QRCode from "qrcode";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api";
import { PHONE_IDLE_HOURS } from "@/lib/phone-link";
import type { FieldValue } from "@/lib/values";

import { usePhone, type PhoneLink } from "./use-phone";

type PhoneContextValue = PhoneLink & { connect: () => void; available: boolean };

const PhoneContext = createContext<PhoneContextValue | null>(null);

/** The phone camera link for the lab open on this computer, or null outside the runner. */
export function usePhoneCamera(): PhoneContextValue | null {
  return useContext(PhoneContext);
}

/**
 * Owns the phone link for one lab in the runner: polling, the QR dialog, and handing photos that
 * arrive to the runner.
 */
export function PhoneCameraProvider({
  labId,
  available,
  onImageStep,
  onArrive,
  children,
}: {
  labId: string;
  /** False when the lab can't be edited (finished): no phone can be connected. */
  available: boolean;
  onImageStep: boolean;
  onArrive: (fieldId: string, value: FieldValue, url: string | null) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<LinkState>({ kind: "loading" });
  const phone = usePhone(labId, {
    enabled: available,
    onImageStep,
    waiting: open,
    onArrive: (fieldId, value, url) => {
      onArrive(fieldId, value, url);
      toast.success("Photo from your phone added", { id: `phone-${fieldId}` });
    },
    // The dialog closes on its own once the phone opens the link.
    onConnected: () => {
      setOpen(false);
      toast.success("Phone connected. Pictures you take there show up here.");
    },
  });
  const { createLink } = phone;

  // A new link per click (never from an effect, which can run twice and make two links).
  const connect = useCallback(() => {
    setOpen(true);
    setLink({ kind: "loading" });
    createLink()
      .then(async ({ path }) => {
        const url = `${window.location.origin}${path}`;
        const qr = await QRCode.toString(url, {
          type: "svg",
          margin: 0,
          errorCorrectionLevel: "M",
        });
        setLink({ kind: "ready", url, qr });
      })
      .catch((failure: unknown) => setLink({ kind: "error", message: errorMessage(failure) }));
  }, [createLink]);

  return (
    <PhoneContext.Provider value={{ ...phone, connect, available }}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          {open ? (
            <ConnectPhone link={link} ended={phone.status.state === "none"} onRetry={connect} />
          ) : null}
        </DialogContent>
      </Dialog>
    </PhoneContext.Provider>
  );
}

type LinkState =
  | { kind: "loading" }
  | { kind: "ready"; url: string; qr: string }
  | { kind: "error"; message: string };

function ConnectPhone({
  link,
  ended: noLink,
  onRetry,
}: {
  link: LinkState;
  ended: boolean;
  onRetry: () => void;
}) {
  const [copied, setCopied] = useState(false);
  // The code stopped working while showing (for example, this computer's session ended).
  const ended = link.kind === "ready" && noLink;

  return (
    <>
      <DialogHeader
        title="Use your phone's camera"
        description="Scan this with your phone's camera. No sign-in: the phone can only send pictures into this lab."
      />
      {link.kind === "error" ? (
        <div className="grid gap-3">
          <p className="text-small text-danger" role="alert">
            {link.message}
          </p>
          <Button variant="secondary" onClick={onRetry}>
            <RotateCcw />
            Try again
          </Button>
        </div>
      ) : ended ? (
        <div className="grid gap-3">
          <p className="text-body text-ink">That code isn't connected any more.</p>
          <Button onClick={onRetry}>
            <RotateCcw />
            Show a new code
          </Button>
        </div>
      ) : (
        <div className="grid justify-items-center gap-4">
          <div className="grid size-56 place-items-center border border-ink bg-white p-3">
            {link.kind === "ready" ? (
              <span
                className="block size-full [&_svg]:size-full"
                role="img"
                aria-label="QR code that connects your phone to this lab"
                dangerouslySetInnerHTML={{ __html: link.qr }}
              />
            ) : (
              <Spinner className="text-black" />
            )}
          </div>
          <p className="flex items-center gap-2 text-caption text-ink-muted" aria-live="polite">
            <Spinner className="size-3.5" />
            Waiting for your phone to open the link
          </p>
        </div>
      )}
      <div className="grid gap-3 border-t border-line pt-4">
        <p className="text-caption leading-relaxed text-ink-muted">
          It disconnects when you leave this computer, when you disconnect it, or after{" "}
          {PHONE_IDLE_HOURS} hours unused.
        </p>
        {link.kind === "ready" && !ended ? (
          <Button
            variant="ghost"
            size="sm"
            className="justify-self-start"
            onClick={() => {
              void navigator.clipboard.writeText(link.url).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? "Link copied" : "Copy the link instead"}
          </Button>
        ) : null}
      </div>
    </>
  );
}

/** "Phone connected", next to the save status in the runner header. */
export function PhoneStatusIndicator() {
  const phone = usePhoneCamera();
  const [busy, setBusy] = useState(false);
  if (phone?.status.state !== "connected") return null;
  const since = new Date(phone.status.since).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="-my-1 flex items-center gap-1 rounded-xs px-1 py-1 font-semibold text-ink outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-pen data-[state=open]:bg-surface-sunken"
        aria-label={`${phone.status.phone} connected. Phone options`}
      >
        <Smartphone className="size-3.5" />
        <span className="hidden sm:inline">Phone connected</span>
        <span className="sm:hidden">Phone</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>
          {phone.status.phone} connected at {since}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => phone.connect()}>
          <Smartphone />
          Connect a different phone
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={busy}
          onSelect={async () => {
            setBusy(true);
            try {
              await phone.disconnect();
              toast.success("Phone disconnected");
            } catch (error) {
              toast.error(errorMessage(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Unplug />
          Disconnect phone
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
