"use client";

import { RotateCcw, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

import { FormError } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessage } from "@/lib/api";

type Status =
  | { status: "pending"; code: string }
  | { status: "expired" }
  | { status: "approved"; labId: string };

/**
 * The shared computer's side of phone approval: show a short code (and a QR of the approve
 * link), then wait for the owner to approve it from their signed-in phone.
 */
export function PhoneJoin({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  const [pairing, setPairing] = useState<{ id: string; code: string } | null>(null);
  const code = pairing?.code ?? null;
  const [qr, setQr] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Ask for a code.
  useEffect(() => {
    let cancelled = false;
    api<{ id: string; code: string }>("/api/pair", { body: {} })
      .then(async (next) => {
        if (cancelled) return;
        setPairing(next);
        setExpired(false);
        const link = `${window.location.origin}/approve?code=${next.code}`;
        setQr(await QRCode.toString(link, { type: "svg", margin: 0, errorCorrectionLevel: "M" }));
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(errorMessage(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Wait for the phone.
  useEffect(() => {
    if (!pairing || expired) return;
    const id = window.setInterval(() => {
      void api<Status>(`/api/pair?id=${encodeURIComponent(pairing.id)}`)
        .then((s) => {
          if (s.status === "approved") {
            window.clearInterval(id);
            router.replace(`/labs/${s.labId}`);
            router.refresh();
          } else if (s.status === "expired") {
            setExpired(true);
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(id);
  }, [pairing, expired, router]);

  return (
    <div className="grid gap-5">
      <FormError message={error} />
      {code && !expired ? (
        <>
          <p className="text-body text-ink">
            On your phone, sign in to Stepwise, open <strong>Approve a computer</strong> (or scan
            the code), enter this code, and choose the lab.
          </p>
          <div className="flex items-center gap-6 border-y-2 border-ink py-5">
            <p
              className="font-mono text-heading font-semibold tracking-[0.18em] text-ink"
              aria-label={`Code ${code.split("").join(" ")}`}
            >
              {code}
            </p>
            {qr ? (
              <span
                className="ml-auto block size-24 shrink-0 bg-white p-1.5 [&_svg]:size-full"
                aria-hidden="true"
                dangerouslySetInnerHTML={{ __html: qr }}
              />
            ) : null}
          </div>
          <p className="flex items-center gap-2 text-caption text-ink-muted">
            <Spinner className="size-3.5" />
            Waiting for your phone. The code works for 10 minutes.
          </p>
        </>
      ) : expired ? (
        <div className="grid gap-3">
          <p className="text-body text-ink">That code expired before it was approved.</p>
          <Button onClick={() => setAttempt((n) => n + 1)}>
            <RotateCcw />
            Get a new code
          </Button>
        </div>
      ) : error ? null : (
        <p className="flex items-center gap-2 text-body text-ink-muted">
          <Spinner /> Getting a code…
        </p>
      )}
      <Button type="button" variant="ghost" onClick={onBack}>
        Use the room code instead
      </Button>
    </div>
  );
}

export function PhoneJoinButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="secondary" className="w-full" onClick={onClick}>
      <Smartphone />
      Approve from my phone instead
    </Button>
  );
}
