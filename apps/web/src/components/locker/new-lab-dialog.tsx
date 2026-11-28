"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileText, KeyRound, Sparkles, UploadCloud, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Turnstile } from "@/components/turnstile";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessage, keys } from "@/lib/api";
import type { Allowance } from "@/lib/locker-types";
import { cn, formatBytes } from "@/lib/utils";

const MAX_BYTES = 25 * 1024 * 1024;

type StartOptions = {
  reused: boolean;
  hosted: { remaining: number; limit: number; available: boolean };
  byok: { configured: boolean; provider: string | null; hint: string | null };
};

type Stage =
  | { kind: "pick" }
  | { kind: "loading"; labId: string }
  | { kind: "uploading"; progress: number }
  | { kind: "choose"; labId: string; options: StartOptions };

function putWithProgress(url: string, file: File, onProgress: (pct: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("x-ms-blob-type", "BlockBlob");
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Upload failed (${xhr.status}). Try again.`));
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    xhr.send(file);
  });
}

function validate(file: File): string | null {
  const name = file.name.toLowerCase();
  if (!name.endsWith(".docx") && !name.endsWith(".pdf")) {
    return "Choose a Word (.docx) or PDF file. Older .doc files need to be saved as .docx first.";
  }
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_BYTES) return `That file is ${formatBytes(file.size)}. The limit is 25 MB.`;
  return null;
}

type Request = { folderId: string | null; resumeLabId?: string };

export function NewLabDialog({
  request,
  onOpenChange,
}: {
  request: Request | null;
  onOpenChange: (open: boolean) => void;
}) {
  // A new key per request gives every opening a fresh flow without resetting state in effects.
  const [seq, setSeq] = useState(0);
  const [last, setLast] = useState<Request | null>(null);
  if (request !== last) {
    setLast(request);
    if (request) setSeq((n) => n + 1);
  }
  return (
    <Dialog open={request !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {request ? (
          <NewLabFlow key={seq} request={request} onClose={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function NewLabFlow({ request, onClose }: { request: Request; onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>(
    request.resumeLabId ? { kind: "loading", labId: request.resumeLabId } : { kind: "pick" },
  );
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [picked, setPicked] = useState<"hosted" | "byok" | null>(null);
  const [starting, setStarting] = useState(false);

  // Resuming a lab that was uploaded but never started: load the current options.
  useEffect(() => {
    if (stage.kind !== "loading") return;
    const labId = stage.labId;
    let cancelled = false;
    api<Allowance>("/api/me/allowance")
      .then((a) => {
        if (cancelled) return;
        setStage({
          kind: "choose",
          labId,
          options: {
            reused: false,
            hosted: { remaining: a.remaining, limit: a.limit, available: a.hostedAvailable },
            byok: {
              configured: a.key !== null,
              provider: a.key?.provider ?? null,
              hint: a.key?.hint ?? null,
            },
          },
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [stage]);

  const choose = stage.kind === "choose" ? stage : null;
  const estimate = useQuery({
    queryKey: ["estimate", choose?.labId],
    queryFn: () =>
      api<{ lowUsd: number; highUsd: number }>(`/api/labs/${choose?.labId ?? ""}/estimate`),
    enabled: Boolean(choose && !choose.options.reused && choose.options.byok.configured),
    staleTime: Infinity,
  });

  const hostedUsable = Boolean(
    choose && choose.options.hosted.available && choose.options.hosted.remaining > 0,
  );
  const mode: "hosted" | "byok" | null =
    picked ?? (hostedUsable ? "hosted" : choose?.options.byok.configured ? "byok" : null);
  const setMode = setPicked;

  function pick(next: File | undefined) {
    if (!next) return;
    const problem = validate(next);
    setError(problem);
    if (problem) return;
    setFile(next);
    setName(
      next.name
        .replace(/\.(docx|pdf)$/i, "")
        .replace(/[_-]+/g, " ")
        .trim(),
    );
  }

  async function upload() {
    if (!file) return;
    if (!token) {
      setError("Hold on a moment while we run a quick security check, then try again.");
      return;
    }
    setError(null);
    setStage({ kind: "uploading", progress: 0 });
    try {
      const { documentId, uploadUrl } = await api<{ documentId: string; uploadUrl: string }>(
        "/api/uploads",
        { body: { fileName: file.name, size: file.size, turnstileToken: token } },
      );
      await putWithProgress(uploadUrl, file, (progress) =>
        setStage({ kind: "uploading", progress }),
      );
      const result = await api<{ labId: string; options: StartOptions }>(
        `/api/uploads/${documentId}/complete`,
        { body: { folderId: request.folderId, name } },
      );
      void qc.invalidateQueries({ queryKey: ["locker"] });
      if (result.options.reused) {
        void qc.invalidateQueries({ queryKey: keys.allowance });
      }
      setStage({ kind: "choose", labId: result.labId, options: result.options });
    } catch (err) {
      setError(err instanceof Error && !("status" in err) ? err.message : errorMessage(err));
      setStage({ kind: "pick" });
    }
  }

  async function start() {
    if (!choose) return;
    if (choose.options.reused) {
      onClose();
      router.push(`/labs/${choose.labId}`);
      return;
    }
    if (!mode) return;
    setStarting(true);
    setError(null);
    try {
      await api(`/api/labs/${choose.labId}/process`, { body: { mode } });
      void qc.invalidateQueries({ queryKey: keys.allowance });
      void qc.invalidateQueries({ queryKey: ["locker"] });
      onClose();
      router.push(`/labs/${choose.labId}`);
    } catch (err) {
      setError(errorMessage(err));
      setStarting(false);
    }
  }

  if (stage.kind === "loading") {
    return (
      <>
        <DialogHeader title="Prepare your lab" description="Checking your free labs and API key…" />
        {error ? (
          <p role="alert" className="rounded-sm bg-danger-soft px-3 py-2.5 text-small text-danger">
            {error}
          </p>
        ) : (
          <div className="grid place-items-center py-8">
            <Spinner className="size-5 text-ink-faint" />
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {stage.kind !== "choose" ? (
        <>
          <DialogHeader
            title="New lab"
            description="Upload the lab manual exactly as your course gave it to you."
          />
          {stage.kind === "uploading" ? (
            <div className="grid gap-3 rounded-sm border border-line bg-surface-sunken p-5">
              <div className="flex items-center gap-3">
                <FileText className="size-5 text-ink-muted" />
                <span className="min-w-0 flex-1 truncate text-small font-medium">{file?.name}</span>
                <span className="font-mono text-caption text-ink-muted tabular">
                  {stage.progress < 100 ? `${stage.progress}%` : "Checking…"}
                </span>
              </div>
              <Progress value={stage.progress} label="Upload progress" />
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  pick(e.dataTransfer.files[0]);
                }}
                className={cn(
                  "grid place-items-center gap-2 rounded-sm border border-dashed px-6 py-9 text-center transition-colors",
                  dragging
                    ? "border-ink bg-surface-sunken"
                    : "border-line-strong bg-surface-sunken/50 hover:border-ink-faint",
                )}
              >
                {file ? (
                  <>
                    <span className="grid size-10 place-items-center rounded-sm bg-pen-soft text-pen">
                      <CheckCircle2 className="size-5" />
                    </span>
                    <span className="max-w-full truncate text-small font-medium">{file.name}</span>
                    <span className="text-caption text-ink-faint">
                      {formatBytes(file.size)} · Click to choose a different file
                    </span>
                  </>
                ) : (
                  <>
                    <span className="grid size-10 place-items-center rounded-sm bg-surface text-ink-muted">
                      <UploadCloud className="size-5" />
                    </span>
                    <span className="text-small font-medium">
                      Drop your manual here, or click to browse
                    </span>
                    <span className="text-caption text-ink-faint">
                      Word (.docx) or PDF, up to 25 MB
                    </span>
                  </>
                )}
              </button>
              <input
                ref={inputRef}
                type="file"
                accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {file ? (
                <Field
                  label="Lab name"
                  htmlFor="lab-name"
                  hint="Shown in your Lab Locker. You can rename it later."
                >
                  <Input
                    id="lab-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={120}
                  />
                </Field>
              ) : null}
            </>
          )}
          {error ? (
            <p
              role="alert"
              className="rounded-sm bg-danger-soft px-3 py-2.5 text-small text-danger"
            >
              {error}
            </p>
          ) : null}
          <Turnstile onToken={setToken} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={() => void upload()}
              disabled={!file}
              loading={stage.kind === "uploading"}
            >
              Upload
            </Button>
          </DialogFooter>
        </>
      ) : choose?.options.reused ? (
        <>
          <DialogHeader title="Ready to go" description="Your steps are ready now." />
          <div className="flex gap-3 rounded-sm border border-pen/40 bg-pen-soft p-4">
            <Zap className="mt-0.5 size-5 shrink-0 text-pen" />
            <p className="text-small leading-relaxed text-ink">
              Stepwise has already prepared this exact manual, so your lab is ready right now and it
              doesn't use any of your free labs.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={() => void start()}>Open lab</Button>
          </DialogFooter>
        </>
      ) : choose ? (
        <>
          <DialogHeader
            title="Prepare your lab"
            description="Stepwise reads the whole manual and builds your steps. Choose how to pay for that."
          />
          <div role="radiogroup" aria-label="How to prepare" className="grid gap-2.5">
            <ChoiceCard
              selected={mode === "hosted"}
              disabled={!choose.options.hosted.available || choose.options.hosted.remaining <= 0}
              onSelect={() => setMode("hosted")}
              icon={<Sparkles className="size-[18px]" />}
              title="Use a free lab"
              detail={
                !choose.options.hosted.available
                  ? "Free labs are paused for the rest of the month."
                  : choose.options.hosted.remaining > 0
                    ? `${choose.options.hosted.remaining} of ${choose.options.hosted.limit} free labs left this month.`
                    : `You've used all ${choose.options.hosted.limit} free labs this month.`
              }
            />
            <ChoiceCard
              selected={mode === "byok"}
              disabled={!choose.options.byok.configured}
              onSelect={() => setMode("byok")}
              icon={<KeyRound className="size-[18px]" />}
              title="Use my API key"
              detail={
                choose.options.byok.configured ? (
                  <>
                    <span className="font-mono">{choose.options.byok.hint}</span>
                    {" · "}
                    {estimate.data
                      ? `about $${estimate.data.lowUsd.toFixed(2)} to $${estimate.data.highUsd.toFixed(2)} on your account`
                      : estimate.isError
                        ? "cost estimate unavailable"
                        : "estimating cost…"}
                  </>
                ) : (
                  <>
                    Unlimited labs, billed by your AI provider.{" "}
                    <Link
                      href="/settings"
                      className="font-semibold text-pen underline hover:text-pen-hover"
                      onClick={onClose}
                    >
                      Add a key
                    </Link>
                  </>
                )
              }
            />
          </div>
          {error ? (
            <p
              role="alert"
              className="rounded-sm bg-danger-soft px-3 py-2.5 text-small text-danger"
            >
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Later
            </Button>
            <Button onClick={() => void start()} disabled={!mode} loading={starting}>
              Start preparing
            </Button>
          </DialogFooter>
        </>
      ) : null}
    </>
  );
}

function ChoiceCard({
  selected,
  disabled,
  onSelect,
  icon,
  title,
  detail,
}: {
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  title: string;
  detail: React.ReactNode;
}) {
  return (
    <div
      role="radio"
      aria-checked={selected}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onClick={() => !disabled && onSelect()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === " " || e.key === "Enter")) {
          e.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "flex cursor-pointer gap-3 rounded-sm border p-4 transition-colors",
        selected ? "border-ink bg-surface-sunken" : "border-line hover:border-line-strong",
        disabled && "cursor-default opacity-60 hover:border-line",
      )}
    >
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-sm",
          selected ? "bg-ink text-paper" : "bg-surface-sunken text-ink-muted",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-body font-medium">{title}</span>
        <span className="mt-0.5 block text-caption leading-relaxed text-ink-muted">{detail}</span>
      </span>
    </div>
  );
}
