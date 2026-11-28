"use client";

import { Camera, Check, ImagePlus, PenLine, RefreshCw, Smartphone, Unplug } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { LogoMark } from "@/components/brand/logo";
import { DrawingPad } from "@/components/drawing/drawing-pad";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiRequestError, errorMessage } from "@/lib/api";
import { prepareImage, uploadImage } from "@/lib/image-upload";
import { PHONE_HIDDEN_POLL_MS, PHONE_POLL_MS } from "@/lib/phone-link";
import type { FieldValue } from "@/lib/values";

import type { CamInput, CamState } from "@/server/phone";

type Ok = Extract<CamState, { status: "ok" }>;

/**
 * Claim a link once per page load. Two claims in flight (React runs effects twice in
 * development, or a quick remount) would each issue a phone token, and the browser could keep
 * the cookie of the one the server overwrote, leaving this phone locked out of its own link.
 */
const claims = new Map<string, Promise<{ status: "ok" | "ended" }>>();
function claimOnce(base: string) {
  let claim = claims.get(base);
  if (!claim) {
    claim = api<{ status: "ok" | "ended" }>(base, { body: {} });
    claims.set(base, claim);
    claim.catch(() => claims.delete(base));
  }
  return claim;
}
/** What this phone sent in this page view, shown before the next poll confirms it. */
type Local = Record<string, { url: string; state: "sending" | "sent" | "error"; message?: string }>;

/**
 * The phone's side of a phone camera link: follows the step the computer is on and, when that
 * step needs a picture, offers the camera.
 */
export function CamView({ token }: { token: string }) {
  const [state, setState] = useState<CamState | null>(null);
  const [local, setLocal] = useState<Local>({});
  const base = `/api/cam/${encodeURIComponent(token)}`;

  const load = useCallback(async () => {
    const visible = document.visibilityState === "visible";
    try {
      const next = await api<CamState>(`${base}?visible=${visible ? 1 : 0}`);
      setState(next);
      return next;
    } catch {
      return null; // Offline for a moment: keep showing the last state.
    }
  }, [base]);

  // Claim the link, then follow the computer: every 2 s while visible, slower when hidden.
  useEffect(() => {
    let timer: number | undefined;
    let stopped = false;
    const tick = async () => {
      const next = await load();
      if (stopped || next?.status === "ended") return;
      const wait = document.visibilityState === "visible" ? PHONE_POLL_MS : PHONE_HIDDEN_POLL_MS;
      timer = window.setTimeout(() => void tick(), wait);
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(timer);
      void tick();
    };
    void claimOnce(base)
      .then((claim) => {
        if (claim.status === "ended") setState({ status: "ended" });
        else void tick();
      })
      .catch(() => setState({ status: "ended" }));
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [base, load]);

  const send = useCallback(
    async (fieldId: string, value: FieldValue, previewUrl: string) => {
      setLocal((p) => ({ ...p, [fieldId]: { url: previewUrl, state: "sending" } }));
      try {
        await api(`${base}/values/${encodeURIComponent(fieldId)}`, {
          method: "PUT",
          body: { value },
        });
        setLocal((p) => ({ ...p, [fieldId]: { url: previewUrl, state: "sent" } }));
        void load();
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 410) {
          setState({ status: "ended" });
          return;
        }
        setLocal((p) => ({
          ...p,
          [fieldId]: { url: previewUrl, state: "error", message: errorMessage(error) },
        }));
      }
    },
    [base, load],
  );

  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <header className="flex h-14 items-center gap-2.5 border-b border-ink px-5">
        <LogoMark className="size-6" />
        <span className="font-display text-body leading-none text-ink">Stepwise</span>
        {state?.status === "ok" ? (
          <span className="ml-auto flex items-center gap-1.5 text-caption font-semibold text-ink">
            <Smartphone className="size-3.5" />
            Connected
          </span>
        ) : null}
      </header>
      <main className="flex flex-1 flex-col px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6">
        {state === null ? (
          <p className="flex items-center gap-2 text-body text-ink-muted">
            <Spinner /> Connecting to your computer…
          </p>
        ) : state.status === "ended" ? (
          <Ended />
        ) : (
          <Connected state={state} local={local} base={base} onSend={send} />
        )}
      </main>
    </div>
  );
}

function Ended() {
  return (
    <div className="grid gap-3 animate-fade-in">
      <Unplug className="size-7 text-ink" />
      <h1 className="font-display text-heading leading-[1.08] text-ink">
        This phone is no longer connected
      </h1>
      <p className="text-lead leading-relaxed text-ink-muted">
        To send pictures again, choose <strong className="text-ink">Use my phone's camera</strong>{" "}
        on your computer and scan the new code.
      </p>
    </div>
  );
}

function Connected({
  state,
  local,
  base,
  onSend,
}: {
  state: Ok;
  local: Local;
  base: string;
  onSend: (fieldId: string, value: FieldValue, previewUrl: string) => Promise<void>;
}) {
  if (state.finished) {
    return (
      <div className="grid gap-3 animate-fade-in">
        <p className="text-caption text-ink-muted">Connected to {state.labName}</p>
        <h1 className="font-display text-heading leading-[1.08] text-ink">This lab is finished</h1>
        <p className="text-lead leading-relaxed text-ink-muted">
          Reopen it on your computer to change a picture.
        </p>
      </div>
    );
  }
  if (state.inputs.length === 0) {
    return (
      <div className="grid gap-3 animate-fade-in">
        <Camera className="size-7 text-ink" />
        <h1 className="font-display text-heading leading-[1.08] text-ink">
          Connected to {state.labName}
        </h1>
        <p className="text-lead leading-relaxed text-ink-muted">
          When a step needs a picture, it shows up here.
        </p>
      </div>
    );
  }
  // The One Yellow Rule: only the first picture still to take gets the highlighted button.
  const next = state.inputs.find((i) => !i.sent && local[i.fieldId]?.state !== "sent");
  return (
    <div key={state.stepId} className="grid gap-10 animate-slide-up">
      <h1 className="-mb-7 text-caption font-normal text-ink-muted">{state.labName}</h1>
      {state.inputs.map((input) => (
        <PictureInput
          key={input.fieldId}
          input={input}
          local={local[input.fieldId]}
          primary={input.fieldId === next?.fieldId}
          base={base}
          onSend={onSend}
        />
      ))}
    </div>
  );
}

function PictureInput({
  input,
  local,
  primary,
  base,
  onSend,
}: {
  input: CamInput;
  local: Local[string] | undefined;
  primary: boolean;
  base: string;
  onSend: (fieldId: string, value: FieldValue, previewUrl: string) => Promise<void>;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = preparing || local?.state === "sending";
  const thumb = local?.url ?? input.sent?.url ?? null;
  const sent = local ? local.state === "sent" : Boolean(input.sent);

  async function choose(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose a photo or image file.");
      return;
    }
    setError(null);
    setPreparing(true);
    try {
      const prepared = await prepareImage(file);
      const value = await uploadImage(`${base}/images`, prepared);
      await onSend(input.fieldId, value, URL.createObjectURL(prepared.blob));
    } catch (failure) {
      setError(
        failure instanceof Error && !("status" in failure)
          ? failure.message
          : errorMessage(failure),
      );
    } finally {
      setPreparing(false);
    }
  }

  const failed = error ?? (local?.state === "error" ? (local.message ?? null) : null);
  return (
    <section className="grid gap-4" aria-labelledby={`${input.fieldId}-label`}>
      <h2
        id={`${input.fieldId}-label`}
        className="font-display text-heading leading-[1.08] text-ink"
      >
        <span className="text-ink-muted">Photo for </span>
        <span className={sent ? undefined : "hl"}>{input.label}</span>
      </h2>

      {thumb ? (
        <figure className="grid gap-2">
          <div className="relative grid place-items-center overflow-hidden border border-line-strong bg-surface-sunken">
            {/* A blob URL or a short-lived storage link; next/image can't optimize either. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumb}
              alt={`Your picture for ${input.label}`}
              className="max-h-72 w-full object-contain"
            />
            {sending ? (
              <span className="absolute inset-0 grid place-items-center bg-paper/60">
                <Spinner />
              </span>
            ) : null}
          </div>
          <figcaption
            className="flex items-center gap-1.5 text-small font-semibold text-ink"
            aria-live="polite"
          >
            {sending ? (
              "Sending…"
            ) : sent ? (
              <>
                <Check className="size-4 text-pen" strokeWidth={3} />
                Sent to your computer
              </>
            ) : null}
          </figcaption>
        </figure>
      ) : null}

      {failed ? (
        <p className="text-small text-danger" role="alert">
          {failed}
        </p>
      ) : null}

      <div className="grid gap-2.5">
        <Button
          size="lg"
          variant={primary ? "primary" : "secondary"}
          className="h-14 w-full text-lead"
          disabled={sending}
          onClick={() => cameraRef.current?.click()}
        >
          {thumb ? <RefreshCw /> : <Camera />}
          {thumb ? "Replace" : "Take photo"}
        </Button>
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            variant="secondary"
            className="h-12"
            disabled={sending}
            onClick={() => libraryRef.current?.click()}
          >
            <ImagePlus />
            Choose from library
          </Button>
          <Button
            variant="secondary"
            className="h-12"
            disabled={sending}
            onClick={() => setDrawing(true)}
          >
            <PenLine />
            {input.sent?.strokesUrl ? "Edit drawing" : "Draw instead"}
          </Button>
        </div>
      </div>

      <DrawingPad
        open={drawing}
        onOpenChange={setDrawing}
        label={input.label}
        backdrop={input.backdrop}
        strokesUrl={input.sent?.strokesUrl ?? null}
        uploadEndpoint={`${base}/images`}
        onSaved={(value, previewUrl) => onSend(input.fieldId, value, previewUrl)}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={libraryRef}
        type="file"
        accept="image/png,image/jpeg,image/*"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </section>
  );
}
