"use client";

import type { TemplateField } from "@stepwise/schema";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  CloudOff,
  ChevronLeft,
  Clock,
  Hourglass,
  ListChecks,
  Loader2,
  Maximize2,
  Package,
  PenLine,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { PhoneCameraProvider, PhoneStatusIndicator } from "@/components/phone/phone-camera";
import { RoomButton } from "@/components/rooms/room-dialog";
import { HiddenSpaces, SpotsPrompt } from "@/components/spots/what-is-this";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTrigger } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip } from "@/components/ui/tooltip";
import { api, errorMessage } from "@/lib/api";
import { answerSummary } from "@/lib/answer-summary";
import { PHASE_LABEL, type FlatStep, type LabState } from "@/lib/lab-types";
import { cn } from "@/lib/utils";
import { hasValue } from "@/lib/values";

import { formulaEnv } from "./calc";
import { FieldInput } from "./fields";
import { useLabAccess } from "./lab-access";
import { RunningTimerBar, WaitTimer } from "./wait-timer";
import { useLab, type LabRunner, type SaveState } from "./use-lab";

export function Runner({ initial }: { initial: LabState }) {
  const runner = useLab(initial);
  const { lab, steps } = runner;
  const router = useRouter();
  const { guest } = useLabAccess();
  const [overviewOpen, setOverviewOpen] = useState(false);

  const firstOpen = useMemo(() => {
    const byId = steps.find((s) => s.step.id === initial.currentStepId);
    return byId?.index ?? steps.find((s) => !initial.doneSteps.includes(s.step.id))?.index ?? 0;
  }, [steps, initial.currentStepId, initial.doneSteps]);
  // Where the student is: a step id, and its position for when the step itself goes away
  // (answering "What is this?" can remove a step) or new steps arrive after the last one.
  const [pos, setPos] = useState(() => ({ index: firstOpen, id: steps[firstOpen]?.step.id }));
  const found = pos.id === undefined ? -1 : steps.findIndex((s) => s.step.id === pos.id);
  const index = found >= 0 ? found : Math.min(pos.index, steps.length);
  const current: FlatStep | undefined = steps[Math.min(index, Math.max(steps.length - 1, 0))];
  const atEnd = index >= steps.length;

  const go = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(next, steps.length));
      setPos({ index: clamped, id: steps[clamped]?.step.id });
      const step = steps[clamped];
      if (step) runner.rememberStep(step.step.id);
      setOverviewOpen(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [steps, runner],
  );

  const next = useCallback(() => {
    if (current && !runner.readOnly && !runner.done.has(current.step.id)) {
      void runner.markDone(current.step.id, true);
    }
    go(index + 1);
  }, [current, runner, go, index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next]);

  const doneCount = steps.filter((s) => runner.done.has(s.step.id)).length;
  const processing = lab.template?.status === "processing";
  const back = (lab.folderId ? `/locker/${lab.folderId}` : "/locker") as Route;

  async function goFinish() {
    await runner.flush();
    router.push(`/labs/${lab.id}/finish`);
  }

  return (
    <PhoneCameraProvider
      labId={lab.id}
      available={!runner.readOnly}
      onImageStep={!atEnd && Boolean(current?.fields.some((f) => f.type === "image"))}
      onArrive={(fieldId, value, url) => runner.acceptRemote(fieldId, value, url ?? undefined)}
    >
      <div className="min-h-dvh">
        <header className="sticky top-0 z-30 border-b border-ink bg-paper">
          <div className="flex h-16 items-center gap-2 px-3 sm:gap-3 sm:px-5">
            {guest ? null : (
              <Button asChild variant="ghost" size="icon" aria-label="Back to Lab Locker">
                <Link href={back}>
                  <ChevronLeft />
                </Link>
              </Button>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-lead leading-tight">{lab.name}</p>
              <p className="flex items-center gap-2 overflow-hidden whitespace-nowrap text-caption text-ink-faint">
                <span className="tabular">
                  {steps.length ? (
                    <>
                      {doneCount} of {steps.length}
                      <span className="hidden sm:inline"> steps</span> done
                      {processing ? " so far" : ""}
                    </>
                  ) : (
                    "Preparing your steps"
                  )}
                </span>
                <SaveIndicator state={runner.saveState} />
                <PhoneStatusIndicator />
              </p>
            </div>
            <Button
              variant="secondary"
              className="lg:hidden"
              onClick={() => setOverviewOpen(true)}
              aria-label="Show all steps"
            >
              <ListChecks />
              <span className="hidden sm:inline">Steps</span>
            </Button>
            {guest ? null : <RoomButton labId={lab.id} />}
            {lab.status === "finished" ? (
              <Button asChild variant="soft">
                <Link href={`/labs/${lab.id}/finish`}>
                  <CheckCircle2 />
                  Download
                </Link>
              </Button>
            ) : processing || lab.status === "failed" ? (
              <Tooltip content="Finish unlocks once the whole manual is prepared.">
                <span tabIndex={0}>
                  <Button variant="secondary" disabled>
                    Finish
                  </Button>
                </span>
              </Tooltip>
            ) : (
              <Button
                variant={steps.length && doneCount === steps.length ? "primary" : "secondary"}
                onClick={() => void goFinish()}
                disabled={!steps.length}
              >
                Finish
              </Button>
            )}
          </div>
          <Progress
            value={doneCount}
            max={Math.max(steps.length, 1)}
            className="h-1 bg-transparent"
            tone={lab.status === "finished" ? "success" : "primary"}
            label="Lab progress"
          />
          <RunningTimerBar
            labId={lab.id}
            steps={steps}
            currentStepId={atEnd ? undefined : current?.step.id}
            onGo={go}
          />
        </header>

        <div className="mx-auto flex max-w-[1240px] gap-8 px-4 sm:px-6 lg:px-8">
          <aside className="sticky top-[68px] hidden h-[calc(100dvh-68px)] w-[300px] shrink-0 overflow-y-auto border-r border-line py-6 pr-5 lg:block">
            <Overview runner={runner} index={index} onSelect={go} />
          </aside>

          <div className="min-w-0 flex-1 pb-32 pt-6 sm:pt-10">
            <div className="mx-auto max-w-2xl">
              <Banners runner={runner} />
              <SpotsPrompt runner={runner} />
              {steps.length === 0 ? (
                lab.status === "failed" ? null : (
                  <Preparing runner={runner} />
                )
              ) : atEnd || !current ? (
                <EndOfSteps
                  runner={runner}
                  onBack={() => go(steps.length - 1)}
                  onFinish={() => void goFinish()}
                />
              ) : (
                <StepCard
                  key={current.step.id}
                  runner={runner}
                  item={current}
                  total={steps.length}
                  onBack={() => go(index - 1)}
                  onNext={next}
                  during={steps.filter((s) => s.step.during_wait === current.step.id)}
                  onGo={go}
                />
              )}
            </div>
          </div>
        </div>

        {overviewOpen ? (
          <div
            className="fixed inset-0 z-50 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="All steps"
          >
            <button
              type="button"
              aria-label="Close"
              className="absolute inset-0 bg-scrim animate-fade-in"
              onClick={() => setOverviewOpen(false)}
            />
            <div className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto border-t-2 border-ink bg-paper p-4 pb-8 animate-slide-up">
              <div className="mb-2 flex items-center justify-between">
                <p className="font-display text-title">All steps</p>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Close"
                  onClick={() => setOverviewOpen(false)}
                >
                  <X />
                </Button>
              </div>
              <Overview runner={runner} index={index} onSelect={go} />
            </div>
          </div>
        ) : null}
      </div>
    </PhoneCameraProvider>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === "idle") return null;
  return (
    <span
      className={cn(
        "flex items-center gap-1",
        state === "error"
          ? "text-danger"
          : state === "saving"
            ? "text-ink-faint"
            : state === "offline"
              ? "font-semibold text-ink"
              : "text-pen",
      )}
      aria-live="polite"
    >
      {state === "offline" ? (
        <>
          <CloudOff className="size-3.5" />
          <span>
            Offline<span className="hidden sm:inline"> · saved on this device</span>
          </span>
        </>
      ) : state === "saving" ? (
        <>
          <Loader2 className="size-3 animate-spin" />
          <span className="sr-only sm:not-sr-only">Saving</span>
        </>
      ) : state === "saved" ? (
        <>
          <Check className="size-3" />
          <span className="sr-only sm:not-sr-only">Saved</span>
        </>
      ) : (
        <>
          <AlertTriangle className="size-3" /> Not saved
        </>
      )}
    </span>
  );
}

function stepComplete(runner: LabRunner, item: FlatStep): boolean {
  return runner.done.has(item.step.id);
}

function needsCheck(runner: LabRunner, fields: TemplateField[]): boolean {
  return fields.some((f) =>
    f.spot ? !runner.spots[f.id] : f.confidence !== "high" && !runner.values[f.id]?.confirmed,
  );
}

function Overview({
  runner,
  index,
  onSelect,
}: {
  runner: LabRunner;
  index: number;
  onSelect: (i: number) => void;
}) {
  const { steps, lab } = runner;
  const sections = runner.sections;
  const total = lab.template?.totalSections ?? null;
  const processing = lab.template?.status === "processing";
  return (
    <nav aria-label="Steps" className="grid gap-5">
      {sections.map((section) => {
        const items = steps.filter((s) => s.section.id === section.id);
        const done = items.filter((s) => stepComplete(runner, s)).length;
        return (
          <div key={section.id}>
            <div className="mb-1.5 flex items-baseline justify-between gap-2 px-2">
              <p className="truncate text-small font-bold text-ink">{section.title}</p>
              <p className="shrink-0 font-mono text-micro text-ink-faint tabular">
                {done}/{items.length}
              </p>
            </div>
            <p className="mb-1 px-2 text-micro font-medium uppercase tracking-wider text-ink-faint">
              {PHASE_LABEL[section.phase]}
            </p>
            <ol className="grid gap-px">
              {items.map((item) => {
                const isDone = stepComplete(runner, item);
                const active = item.index === index;
                return (
                  <li key={item.step.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(item.index)}
                      aria-current={active ? "step" : undefined}
                      className={cn(
                        "flex w-full items-start gap-2.5 rounded-xs px-2 py-2 text-left text-small leading-snug transition-colors",
                        active
                          ? "bg-hl font-semibold text-hl-ink"
                          : "text-ink-muted hover:bg-surface-sunken hover:text-ink",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-px grid size-[18px] shrink-0 place-items-center text-micro font-bold tabular",
                          isDone ? "text-pen" : active ? "text-hl-ink" : "text-ink-faint",
                        )}
                      >
                        {isDone ? <Check className="size-4" strokeWidth={3} /> : item.index + 1}
                      </span>
                      <span className="min-w-0 flex-1">{item.step.title}</span>
                      {item.fields.length ? (
                        <>
                          <PenLine
                            aria-hidden="true"
                            className={cn(
                              "mt-0.5 size-3.5 shrink-0",
                              active ? "text-hl-ink" : "text-pen",
                            )}
                          />
                          <span className="sr-only">(to write down)</span>
                        </>
                      ) : null}
                      {needsCheck(runner, item.fields) ? (
                        <AlertTriangle
                          className="mt-0.5 size-3.5 shrink-0 text-pink-ink"
                          aria-label="Needs a check"
                        />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
      <HiddenSpaces runner={runner} />
      {processing ? (
        <div className="flex items-center gap-2.5 border border-dashed border-line-strong px-3 py-3 text-caption text-ink-muted">
          <Loader2 className="size-4 animate-spin text-ink" />
          {total
            ? `Preparing ${total - sections.length} more section${total - sections.length === 1 ? "" : "s"}…`
            : "Reading your manual…"}
        </div>
      ) : null}
    </nav>
  );
}

function Passages({ item }: { item: FlatStep }) {
  const ids = new Set([...item.step.source, ...item.fields.flatMap((f) => f.source)]);
  const passages = item.section.passages.filter((p) => ids.has(p.id));
  if (!passages.length) {
    return <p className="text-caption text-ink-muted">No source text for this step.</p>;
  }
  return (
    <div className="grid gap-3">
      {passages.map((p) => (
        <blockquote key={p.id} className="font-manual text-body leading-relaxed text-ink">
          <p className="whitespace-pre-line">{p.text}</p>
          {p.page ? (
            <p className="mt-1 font-sans text-micro text-ink-faint">Page {p.page}</p>
          ) : null}
        </blockquote>
      ))}
    </div>
  );
}

/**
 * What kind of step this is, in words: steps that collect answers say so in ballpoint blue (the
 * student's ink), so they stand apart from steps that are only something to do or read.
 */
function StepKind({ item }: { item: FlatStep }) {
  const { step, fields } = item;
  // Only a wait's time is shown: it is the manual's own number, not an estimate.
  const minutes =
    step.kind === "wait" && step.duration_minutes
      ? `${Math.round(step.duration_minutes)} min`
      : null;
  const pictures = fields.length > 0 && fields.every((f) => f.type === "image");
  const kind = fields.length
    ? {
        icon: <PenLine className="size-4" />,
        text: pictures
          ? fields.length === 1
            ? "Add a picture"
            : `Add ${fields.length} pictures`
          : fields.length === 1
            ? "Write down 1 answer"
            : `Write down ${fields.length} answers`,
        tone: "text-pen",
      }
    : step.kind === "wait"
      ? { icon: <Hourglass className="size-4" />, text: "Wait", tone: "text-ink" }
      : {
          icon: <Check className="size-4" />,
          text: "Nothing to write down",
          tone: "text-ink-muted",
        };
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-small">
      <span className={cn("flex items-center gap-1.5 font-semibold", kind.tone)}>
        {kind.icon}
        {kind.text}
      </span>
      {minutes ? (
        <span className="flex items-center gap-1.5 text-ink-muted">
          <Clock className="size-4" />
          {minutes}
        </span>
      ) : null}
    </p>
  );
}

/**
 * The manual's own pictures for this step: on white like the page they came from, with the
 * manual's caption in its own typeface. Tapping one opens it full size.
 */
function Figures({ item, assetUrls }: { item: FlatStep; assetUrls: Record<string, string> }) {
  // Templates prepared before figures existed have none.
  const ids = (item.step.figure_ids as string[] | undefined) ?? [];
  const all = (item.section.figures as FlatStep["section"]["figures"] | undefined) ?? [];
  const figures = ids
    .map((id) => all.find((f) => f.id === id))
    .filter((f): f is NonNullable<typeof f> => f !== undefined && Boolean(assetUrls[f.blob]));
  if (figures.length === 0) return null;
  // Thumbnails keep the step quick to read; the full picture is one tap away.
  return (
    <ul className="mt-8 grid gap-3 sm:grid-cols-2">
      {figures.map((f) => {
        const caption = f.caption ?? "Picture from the manual";
        return (
          <li key={f.id}>
            <Dialog>
              <DialogTrigger
                className="group flex w-full items-center gap-4 rounded-sm border border-line-strong bg-surface p-2 text-left transition-colors hover:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                aria-label={`Show full size: ${caption}`}
              >
                <span className="flex h-20 w-28 shrink-0 items-center justify-center overflow-hidden bg-white p-1">
                  {/* A short-lived storage link; next/image can't optimize it. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={assetUrls[f.blob]}
                    alt=""
                    width={f.width}
                    height={f.height}
                    className="max-h-full max-w-full object-contain"
                  />
                </span>
                <span className="grid min-w-0 gap-1">
                  <span className="line-clamp-2 font-manual text-body leading-snug text-ink">
                    {caption}
                  </span>
                  <span className="flex items-center gap-1 text-caption text-ink-muted group-hover:text-ink">
                    <Maximize2 className="size-3.5" aria-hidden="true" />
                    Full size
                  </span>
                </span>
              </DialogTrigger>
              <DialogContent className="max-w-4xl">
                <DialogHeader title={<span className="font-manual text-title">{caption}</span>} />
                <div className="bg-white p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={assetUrls[f.blob]}
                    alt={caption}
                    width={f.width}
                    height={f.height}
                    className="mx-auto max-h-[75dvh] w-auto object-contain"
                  />
                </div>
              </DialogContent>
            </Dialog>
          </li>
        );
      })}
    </ul>
  );
}

const TICKS_EVENT = "stepwise:materials";

function subscribeTicks(onChange: () => void) {
  window.addEventListener(TICKS_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(TICKS_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readTicks(key: string): string {
  try {
    return localStorage.getItem(key) ?? "[]";
  } catch {
    return "[]";
  }
}

/**
 * The equipment and materials a step needs, as a checklist ticked off at the bench. Ticks stay
 * on this device only.
 */
function Materials({ labId, item }: { labId: string; item: FlatStep }) {
  // Templates prepared before materials existed have none.
  const items = (item.step.materials as string[] | undefined) ?? [];
  const storageKey = `stepwise:materials:${labId}:${item.step.id}`;
  const raw = useSyncExternalStore(
    subscribeTicks,
    () => readTicks(storageKey),
    () => "[]",
  );
  const ticked = useMemo(() => {
    try {
      return new Set(JSON.parse(raw) as string[]);
    } catch {
      return new Set<string>();
    }
  }, [raw]);
  if (items.length === 0) return null;
  const toggle = (name: string) => {
    const next = new Set(ticked);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...next]));
    } catch {
      // Private browsing: the ticks just don't survive a reload.
    }
    window.dispatchEvent(new Event(TICKS_EVENT));
  };
  return (
    <section
      aria-labelledby={`${item.step.id}-materials`}
      className="mt-8 bg-surface-sunken px-5 py-4"
    >
      <h2
        id={`${item.step.id}-materials`}
        className="flex items-center gap-2 text-small font-semibold text-ink"
      >
        <Package className="size-4" />
        You&apos;ll need
        <span className="ml-auto font-mono text-micro font-normal text-ink-muted tabular">
          {items.filter((name) => ticked.has(name)).length}/{items.length}
        </span>
      </h2>
      <ul className="mt-2 grid gap-x-6 sm:grid-cols-2">
        {items.map((name) => {
          const on = ticked.has(name);
          return (
            <li key={name}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(name)}
                className="flex min-h-11 w-full items-center gap-3 text-left text-lead leading-snug"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-xs border-[1.5px] bg-paper",
                    on ? "border-pen" : "border-ink",
                  )}
                >
                  {on ? <Check className="size-3.5 text-pen" strokeWidth={3} /> : null}
                </span>
                <span className={on ? "text-ink-muted" : "text-ink"}>{name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Answers collected in an earlier section that this step only uses, such as the measurements a
 * calculation works from: shown as what the student wrote, with a way back to change them.
 */
function EarlierAnswers({
  runner,
  item,
  onGo,
}: {
  runner: LabRunner;
  item: FlatStep;
  onGo: (index: number) => void;
}) {
  if (item.uses.length === 0) return null;
  return (
    <section aria-labelledby={`${item.step.id}-uses`} className="mt-8 bg-surface-sunken px-5 py-4">
      <h2 id={`${item.step.id}-uses`} className="text-small font-semibold text-ink">
        Uses your earlier answers
      </h2>
      <ul className="mt-3 grid gap-3">
        {item.uses.map(({ field, home }) => {
          const summary = answerSummary(field, runner.values[field.id]?.value);
          return (
            <li
              key={field.id}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"
            >
              <span className="min-w-0 text-body text-ink">{field.label}</span>
              <span className="flex items-baseline gap-3">
                {summary ? (
                  <span className="text-lead text-pen">{summary}</span>
                ) : (
                  <span className="text-body text-ink-muted">Not filled in yet</span>
                )}
                <button
                  type="button"
                  onClick={() => onGo(home)}
                  className="shrink-0 text-caption font-semibold text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink"
                >
                  {summary ? "Change" : "Fill in"}
                  <span className="sr-only">
                    {" "}
                    {field.label} at step {home + 1}
                  </span>
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function StepCard({
  runner,
  item,
  total,
  onBack,
  onNext,
  during,
  onGo,
}: {
  runner: LabRunner;
  item: FlatStep;
  total: number;
  onBack: () => void;
  onNext: () => void;
  during: FlatStep[];
  onGo: (index: number) => void;
}) {
  const { step, fields } = item;
  // A step that only says "read this" opens on the manual's text.
  const [showSource, setShowSource] = useState(fields.length === 0 && !step.detail);
  const allFields = useMemo(() => {
    const map = new Map<string, TemplateField>();
    for (const s of runner.sections) for (const f of s.fields) map.set(f.id, f);
    return map;
  }, [runner.sections]);
  const env = useMemo(() => formulaEnv(allFields, runner.values), [allFields, runner.values]);
  const labelFor = useCallback((id: string) => allFields.get(id)?.label ?? id, [allFields]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const isDone = runner.done.has(step.id);
  const last = item.index === total - 1;

  return (
    <article>
      {/* Only the content animates: a transformed ancestor would trap the fixed action bar. */}
      <div className="animate-slide-up">
        <h1
          ref={heading}
          tabIndex={-1}
          className="font-display text-title-lg leading-[1.2] text-ink outline-none"
        >
          <span className={isDone ? undefined : "hl"}>{step.title}</span>
        </h1>
        <StepKind item={item} />
        {step.detail ? (
          <p className="mt-5 max-w-[38rem] text-title leading-normal text-ink">{step.detail}</p>
        ) : null}
        {step.safety ? (
          // The manual's own caution, word for word, under a pink highlighter stroke.
          <div className="mt-6 flex gap-3">
            <ShieldAlert className="mt-1 size-5 shrink-0 text-pink-ink" aria-label="Safety" />
            <p className="font-manual text-lead leading-relaxed text-ink">
              <span className="hl-pink">{step.safety}</span>
            </p>
          </div>
        ) : null}
        <Figures item={item} assetUrls={runner.lab.assetUrls} />
        <Materials labId={runner.lab.id} item={item} />
        <EarlierAnswers runner={runner} item={item} onGo={onGo} />

        {step.kind === "wait" && step.duration_minutes ? (
          <WaitTimer labId={runner.lab.id} item={item} during={during} onGo={onGo} />
        ) : null}

        {fields.length ? (
          // The answers: under a ballpoint-blue rule, because this is where the student writes.
          <section
            aria-label="Your answers"
            className="mt-10 grid gap-8 border-t-2 border-pen pt-6"
          >
            {fields.map((f) => (
              <FieldInput
                key={f.id}
                field={f}
                runner={runner}
                env={env}
                labelFor={labelFor}
                fieldsById={allFields}
              />
            ))}
          </section>
        ) : null}

        <div className="mt-8">
          <button
            type="button"
            onClick={() => setShowSource((v) => !v)}
            aria-expanded={showSource}
            className="inline-flex items-center gap-1.5 text-caption font-medium text-ink-muted transition-colors hover:text-ink"
          >
            <BookOpen className="size-4" />
            {showSource ? "Hide the manual's text" : "View in manual"}
          </button>
          {showSource ? (
            <div className="relative mt-3 border border-line-strong bg-surface py-4 pl-8 pr-4 animate-fade-in">
              <span aria-hidden="true" className="absolute inset-y-0 left-0 w-3 bg-gutter" />
              <Passages item={item} />
            </div>
          ) : null}
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-ink bg-paper p-3 sm:static sm:mt-10 sm:border-0 sm:bg-transparent sm:p-0">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <Button
            variant="secondary"
            onClick={onBack}
            disabled={item.index === 0}
            aria-label="Previous step"
          >
            <ArrowLeft />
            <span className="hidden sm:inline">Back</span>
          </Button>
          <div className="flex-1" />
          {!runner.readOnly && isDone ? (
            <Button
              variant="ghost"
              onClick={() => void runner.markDone(step.id, false)}
              className="hidden sm:inline-flex"
            >
              <RotateCcw />
              Mark not done
            </Button>
          ) : null}
          <Button onClick={onNext} size="lg" className="min-w-40">
            {runner.readOnly
              ? "Next"
              : last
                ? "Done"
                : fields.length
                  ? "Save and continue"
                  : step.kind === "wait"
                    ? "Done waiting"
                    : "Done, next step"}
            <ArrowRight />
          </Button>
        </div>
      </div>
    </article>
  );
}

function Banners({ runner }: { runner: LabRunner }) {
  const { lab } = runner;
  const { guest } = useLabAccess();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (lab.status === "finished") {
    return (
      <div className="mb-8 flex flex-wrap items-center gap-3 border border-pen/40 bg-pen-soft p-4">
        <CheckCircle2 className="size-5 shrink-0 text-pen" />
        <p className="min-w-0 flex-1 text-small text-ink">
          This lab is finished. Reopen it to change an answer, then finish again for a new file.
        </p>
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/api/labs/${lab.id}/reopen`, { method: "POST", body: {} });
              await runner.refresh();
              router.refresh();
            } catch (error) {
              toast.error(errorMessage(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          Reopen
        </Button>
      </div>
    );
  }
  if (lab.status === "failed" && lab.template?.failure) {
    const f = lab.template.failure;
    return (
      <div className="mb-8 border border-danger/40 bg-danger-soft p-5">
        <div className="flex gap-3">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-danger" />
          <div className="min-w-0">
            <p className="text-body font-semibold text-ink">
              Stepwise couldn't finish preparing this manual
            </p>
            <p className="mt-1 text-small leading-relaxed text-ink-muted">{f.message}</p>
            {lab.template.sections.length ? (
              <p className="mt-1 text-caption text-ink-muted">
                The steps below are ready and your answers are safe. A retry continues where it
                stopped.
              </p>
            ) : null}
            {f.retryable ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {f.cause === "provider_key" && !guest ? (
                  <Button asChild size="sm" variant="secondary">
                    <Link href="/settings">Check my API key</Link>
                  </Button>
                ) : null}
                <RetryButton
                  labId={lab.id}
                  // Retry the way it was started: a fixed key, or the free allowance.
                  mode={
                    f.cause === "provider_key" ? "byok" : (lab.template.lastRunMode ?? "hosted")
                  }
                  onDone={() => void runner.refresh()}
                />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }
  return null;
}

function RetryButton({
  labId,
  mode,
  onDone,
}: {
  labId: string;
  mode: "hosted" | "byok";
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/api/labs/${labId}/process`, { body: { mode, retry: true } });
          toast.success("Trying again.");
          onDone();
        } catch (error) {
          toast.error(errorMessage(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <RotateCcw />
      Try again
    </Button>
  );
}

function Preparing({ runner }: { runner: LabRunner }) {
  const total = runner.lab.template?.totalSections;
  return (
    <div className="animate-fade-in">
      <p className="flex items-center gap-2 text-caption font-semibold text-ink">
        <Loader2 className="size-4 animate-spin" />
        {total ? `Outlined ${total} sections. Writing your first steps…` : "Reading your manual…"}
      </p>
      <h1 className="mt-3 font-display text-heading leading-[1.05]">
        {runner.lab.template?.title ?? "Getting your lab ready"}
      </h1>
      <p className="mt-3 max-w-lg text-lead leading-relaxed text-ink-muted">
        The first steps usually appear in under a minute and the rest keep arriving while you work.
        You can leave this page; your lab will be waiting in your Lab Locker.
      </p>
      <div className="mt-8 grid gap-3">
        {[0.9, 0.75, 0.85].map((w, i) => (
          <div key={i} className="border-t border-line-strong pt-5">
            <Skeleton className="h-4" />
            <div style={{ width: `${w * 100}%` }}>
              <Skeleton className="mt-3 h-3" />
            </div>
            <Skeleton className="mt-5 h-10" />
          </div>
        ))}
      </div>
    </div>
  );
}

function EndOfSteps({
  runner,
  onBack,
  onFinish,
}: {
  runner: LabRunner;
  onBack: () => void;
  onFinish: () => void;
}) {
  const { lab, steps } = runner;
  const processing = lab.template?.status === "processing";
  // A data table can sit on several measurement steps; count each field once.
  const fields = [...new Map(steps.flatMap((s) => s.fields).map((f) => [f.id, f])).values()];
  const missing = fields.filter((f) => f.required && !hasValue(runner.values[f.id]?.value)).length;
  return (
    <div className="animate-slide-up border-y-2 border-ink py-10 text-center">
      {processing ? (
        <>
          <Loader2 className="mx-auto size-8 animate-spin text-ink" />
          <h1 className="mt-4 font-display text-heading">You're caught up</h1>
          <p className="mx-auto mt-2 max-w-md text-body leading-relaxed text-ink-muted">
            The rest of your manual is still being prepared. New steps will appear here
            automatically.
          </p>
          <Button variant="secondary" className="mt-6" onClick={onBack}>
            <ArrowLeft />
            Back to the last step
          </Button>
        </>
      ) : (
        <>
          <Check className="mx-auto size-10 text-pen" strokeWidth={2.5} />
          <h1 className="mt-4 font-display text-heading">That's every step</h1>
          <p className="mx-auto mt-2 max-w-md text-body leading-relaxed text-ink-muted">
            {missing
              ? `${missing} answer${missing === 1 ? " is" : "s are"} still empty. You can finish anyway or go back and fill them in.`
              : "Every answer is filled in. Finish to put them into your manual."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button variant="secondary" onClick={onBack}>
              <ArrowLeft />
              Back
            </Button>
            {lab.status === "finished" ? (
              <Button asChild>
                <Link href={`/labs/${lab.id}/finish`}>Download</Link>
              </Button>
            ) : (
              <Button onClick={onFinish}>Finish</Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
