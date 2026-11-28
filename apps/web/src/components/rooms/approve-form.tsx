"use client";

import { CheckCircle2, Monitor } from "lucide-react";
import { useState } from "react";

import { FormError } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import { normalizeRoomCode } from "@/lib/room-code";
import { cn } from "@/lib/utils";

import { deviceName } from "./device-name";

type Waiting = { userAgent: string | null; createdAt: string };

export function ApproveForm({
  labs,
  initialCode,
  initialLab,
}: {
  labs: { id: string; name: string }[];
  initialCode: string;
  initialLab?: string;
}) {
  const [code, setCode] = useState(initialCode);
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [labId, setLabId] = useState(
    labs.some((l) => l.id === initialLab) ? (initialLab ?? "") : (labs[0]?.id ?? ""),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState<string | null>(null);
  const normalized = normalizeRoomCode(code);

  if (approved) {
    return (
      <div className="mt-8 flex gap-3 border-y-2 border-ink py-6">
        <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-success" />
        <div>
          <p className="font-display text-title">Approved</p>
          <p className="mt-1 text-body text-ink-muted">
            The computer is opening &ldquo;{approved}&rdquo;. Only that lab opens there, and you can
            sign it out from the lab&rsquo;s Open on another computer panel.
          </p>
        </div>
      </div>
    );
  }

  if (!waiting) {
    return (
      <form
        className="mt-8 grid gap-5"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          try {
            setWaiting(await api<Waiting>("/api/pair/describe", { body: { code: normalized } }));
          } catch (failure) {
            setError(errorMessage(failure));
          } finally {
            setBusy(false);
          }
        }}
      >
        <FormError message={error} />
        <Field label="Code from the computer" htmlFor="pair-code">
          <Input
            id="pair-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={10}
            className="h-16 font-mono text-heading uppercase tracking-[0.18em]"
            required
            autoFocus={!initialCode}
          />
        </Field>
        <Button type="submit" size="lg" loading={busy} disabled={normalized.length !== 6}>
          Continue
        </Button>
      </form>
    );
  }

  return (
    <form
      className="mt-8 grid gap-6"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await api("/api/pair/approve", { body: { code: normalized, labId } });
          setApproved(labs.find((l) => l.id === labId)?.name ?? "your lab");
        } catch (failure) {
          setError(errorMessage(failure));
          setBusy(false);
        }
      }}
    >
      <div className="flex gap-3 border-y-2 border-ink py-4">
        <Monitor className="mt-0.5 size-5 shrink-0 text-ink" />
        <div>
          <p className="font-semibold text-ink">{deviceName(waiting.userAgent)} is waiting</p>
          <p className="mt-1 text-small text-ink-muted">
            Only approve a computer you&rsquo;re sitting at. Never approve a code someone else sent
            you.
          </p>
        </div>
      </div>
      <FormError message={error} />
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-caption font-semibold text-ink">Open this lab there</legend>
        {labs.length ? (
          labs.map((l) => (
            <label
              key={l.id}
              className={cn(
                "flex min-h-12 cursor-pointer items-center gap-3 border px-3.5 py-2.5 text-body",
                labId === l.id
                  ? "border-ink bg-surface-sunken"
                  : "border-line-strong hover:border-ink",
              )}
            >
              <input
                type="radio"
                name="lab"
                value={l.id}
                checked={labId === l.id}
                onChange={() => setLabId(l.id)}
                className="size-4"
              />
              {l.name}
            </label>
          ))
        ) : (
          <p className="text-body text-ink-muted">You don&rsquo;t have any labs yet.</p>
        )}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" loading={busy} disabled={!labId}>
          Approve
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          onClick={() => {
            setWaiting(null);
            setError(null);
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
