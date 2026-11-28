"use client";

import { Bell, Hourglass, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import type { FlatStep } from "@/lib/lab-types";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Timer store: when each wait step's timer started, per lab, kept in this browser so a timer
// survives moving between steps and reloading the page.
// ---------------------------------------------------------------------------

type Timers = Record<string, number>;
const listeners = new Set<() => void>();
const cache = new Map<string, Timers>();
const EMPTY: Timers = {};

const storageKey = (labId: string) => `stepwise:timers:${labId}`;

function read(labId: string): Timers {
  const hit = cache.get(labId);
  if (hit) return hit;
  let value: Timers;
  try {
    value = JSON.parse(localStorage.getItem(storageKey(labId)) ?? "{}") as Timers;
  } catch {
    value = EMPTY;
  }
  cache.set(labId, value);
  return value;
}

function write(labId: string, next: Timers) {
  cache.set(labId, next);
  try {
    localStorage.setItem(storageKey(labId), JSON.stringify(next));
  } catch {
    // Private mode or full storage: the timer still runs for this page view.
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key?.startsWith("stepwise:timers:")) {
      cache.clear();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useWaitTimers(labId: string) {
  const timers = useSyncExternalStore(
    subscribe,
    () => read(labId),
    () => EMPTY,
  );
  return {
    timers,
    start: (stepId: string) => write(labId, { ...read(labId), [stepId]: Date.now() }),
    reset: (stepId: string) => {
      write(labId, Object.fromEntries(Object.entries(read(labId)).filter(([k]) => k !== stepId)));
    },
  };
}

/** Re-renders on an interval while active, for countdowns. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

export function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// Alerts: a short chime, and a system notification when the page is in the background.
// ---------------------------------------------------------------------------

function chime() {
  try {
    const ctx = new AudioContext();
    for (const [i, freq] of [880, 1175].entries()) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.22;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.start(t);
      osc.stop(t + 0.22);
    }
  } catch {
    // No audio available.
  }
}

function notify(title: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  if (!document.hidden) return;
  new Notification("Time's up", { body: title });
}

/** Fires once when a running timer reaches zero, even if it ended while the page was closed. */
function useTimeUp(endsAt: number | null, now: number, title: string) {
  const fired = useRef<number | null>(null);
  useEffect(() => {
    if (endsAt === null || now < endsAt || fired.current === endsAt) return;
    fired.current = endsAt;
    // Only make noise for a timer that ended just now, not one found finished on reload.
    if (now - endsAt < 5000) {
      chime();
      notify(title);
      if ("vibrate" in navigator) navigator.vibrate([200, 100, 200]);
    }
  }, [endsAt, now, title]);
}

// ---------------------------------------------------------------------------
// The wait step's timer panel.
// ---------------------------------------------------------------------------

export function WaitTimer({
  labId,
  item,
  during,
  onGo,
}: {
  labId: string;
  item: FlatStep;
  /** Later steps the manual allows doing while this wait runs. */
  during: FlatStep[];
  onGo: (index: number) => void;
}) {
  const { step } = item;
  const minutes = step.duration_minutes ?? 0;
  const { timers, start, reset } = useWaitTimers(labId);
  const startedAt = timers[step.id] ?? null;
  const endsAt = startedAt === null ? null : startedAt + minutes * 60_000;
  const now = useNow(endsAt !== null);
  const left = endsAt === null ? minutes * 60_000 : endsAt - now;
  const finished = endsAt !== null && left <= 0;
  useTimeUp(endsAt, now, step.title);

  return (
    <section aria-label="Timer" className="mt-8 border-t-2 border-ink pt-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <p
          className={cn(
            "font-display text-display-sm leading-none tabular",
            finished ? "text-pen" : "text-ink",
          )}
          role="timer"
          aria-live={finished ? "assertive" : "off"}
        >
          {finished ? "Time's up" : clock(left)}
        </p>
        <div className="flex gap-2">
          {startedAt === null ? (
            <Button
              size="lg"
              onClick={() => {
                if (typeof Notification !== "undefined" && Notification.permission === "default") {
                  void Notification.requestPermission();
                }
                start(step.id);
              }}
            >
              <Hourglass />
              Start the {Math.round(minutes)}-minute timer
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => reset(step.id)}>
              <RotateCcw />
              Reset
            </Button>
          )}
        </div>
      </div>
      <div className="mt-5 h-2 bg-surface-sunken" aria-hidden="true">
        <div
          className="h-full bg-hl transition-[width] duration-300 ease-linear"
          style={{
            width: `${endsAt === null ? 100 : Math.max(0, (left / (minutes * 60_000)) * 100)}%`,
          }}
        />
      </div>
      {startedAt !== null && !finished ? (
        <p className="mt-3 flex items-center gap-1.5 text-caption text-ink-muted">
          <Bell className="size-3.5" />
          You'll hear a chime when it's done. You can keep working on other steps.
        </p>
      ) : null}

      {during.length ? (
        <div className="mt-8">
          <h2 className="font-display text-title">While you wait</h2>
          <p className="mt-1 text-small text-ink-muted">
            The manual lets you do these during this wait.
          </p>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {during.map((d) => (
              <li key={d.step.id}>
                <button
                  type="button"
                  onClick={() => onGo(d.index)}
                  className="grid w-full grid-cols-[2.5rem_minmax(0,1fr)] items-baseline gap-x-2 py-3 text-left hover:bg-surface-sunken"
                >
                  <span className="pl-2 font-display text-caption text-ink-faint tabular">
                    {d.index + 1}
                  </span>
                  <span className="text-body font-semibold text-ink">{d.step.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** A running timer stays visible while the student works on other steps. */
export function RunningTimerBar({
  labId,
  steps,
  currentStepId,
  onGo,
}: {
  labId: string;
  steps: FlatStep[];
  currentStepId: string | undefined;
  onGo: (index: number) => void;
}) {
  const { timers } = useWaitTimers(labId);
  const running = steps
    .filter((s) => timers[s.step.id] !== undefined && s.step.id !== currentStepId)
    .map((s) => ({
      item: s,
      endsAt: (timers[s.step.id] ?? 0) + (s.step.duration_minutes ?? 0) * 60_000,
    }));
  const now = useNow(running.length > 0);
  const latest = running.at(-1);
  useTimeUp(latest?.endsAt ?? null, now, latest?.item.step.title ?? "");
  if (!latest) return null;
  const left = latest.endsAt - now;
  return (
    <button
      type="button"
      onClick={() => onGo(latest.item.index)}
      className={cn(
        "flex w-full items-center gap-3 px-4 py-2 text-left text-small font-semibold sm:px-5",
        left <= 0 ? "bg-pen text-white" : "bg-ink text-paper",
      )}
    >
      <Hourglass className="size-4 shrink-0" />
      <span className="tabular">{left <= 0 ? "Time's up" : clock(left)}</span>
      <span className="min-w-0 flex-1 truncate font-normal opacity-80">
        {latest.item.step.title}
      </span>
      <span className="shrink-0 underline">Go to timer</span>
    </button>
  );
}
