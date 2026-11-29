"use client";

import type { TemplateField } from "@stepwise/schema";
import {
  AlertTriangle,
  Check,
  EyeOff,
  ImagePlus,
  MoreHorizontal,
  PenLine,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import { useCallback, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SPOT_LABEL, type SpotDecision } from "@/lib/spots";
import { cn } from "@/lib/utils";

import type { LabRunner } from "@/components/runner/use-lab";

/**
 * "What is this?" for unsure answer spaces (spec/Tech.md). The student sees the spot in the
 * manual and says what it is; the answer stays in their lab (ADR 0010).
 */

const ICON: Record<SpotDecision, LucideIcon> = {
  input: PenLine,
  image: ImagePlus,
  not_input: EyeOff,
};

const HINT: Record<SpotDecision, string> = {
  input: "Keep it as an answer to type",
  image: "A sketch, graph, or photo goes here",
  not_input: "Part of a figure, a printed table, or decoration",
};

function choices(field: TemplateField): SpotDecision[] {
  return field.spot?.can_hold_image ? ["input", "image", "not_input"] : ["input", "not_input"];
}

/** The spot in the manual: the page around it (PDF) or the words around it (Word). */
export function SpotPicture({
  field,
  assetUrls,
  maxHeight = "22rem",
  className,
}: {
  field: TemplateField;
  assetUrls: Record<string, string>;
  /** The crop scales down to fit this height, keeping the mark on the spot. */
  maxHeight?: string;
  className?: string;
}) {
  const spot = field.spot;
  if (!spot) return null;
  const crop = spot.crop;
  const url = crop ? assetUrls[crop.blob] : undefined;
  if (crop && url) {
    const m = crop.mark;
    return (
      // A photocopy of the page: white stock in both themes, the spot under a pink stroke.
      <figure className={cn("border border-line-strong bg-white", className)}>
        <div
          className="relative mx-auto"
          style={{
            aspectRatio: `${crop.width} / ${crop.height}`,
            width: `min(100%, calc(${maxHeight} * ${(crop.width / crop.height).toFixed(4)}))`,
          }}
        >
          <Image
            src={url}
            alt={`The manual's page around this space: ${field.label}`}
            fill
            unoptimized
            sizes="(min-width: 640px) 640px, 100vw"
            className="object-contain"
          />
          <span
            aria-hidden="true"
            className="absolute rounded-xs border-2 border-pink-ink bg-pink/30 mix-blend-multiply"
            style={{
              left: `${m.x0 * 100}%`,
              top: `${m.y0 * 100}%`,
              width: `${(m.x1 - m.x0) * 100}%`,
              height: `${(m.y1 - m.y0) * 100}%`,
            }}
          />
        </div>
      </figure>
    );
  }
  if (!spot.context.trim()) return null;
  const parts = spot.context.split("⟦⟧");
  return (
    <blockquote
      className={cn(
        "relative border border-line-strong bg-surface py-3 pl-7 pr-4 font-manual text-body leading-relaxed text-ink",
        className,
      )}
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-2.5 bg-gutter" />
      <p className="whitespace-pre-line">
        {parts.map((part, i) => (
          <span key={i}>
            {part}
            {i < parts.length - 1 ? (
              <span className="hl-pink mx-0.5 inline-block min-w-16 align-baseline">
                <span className="sr-only">(this space)</span>
                &nbsp;
              </span>
            ) : null}
          </span>
        ))}
      </p>
    </blockquote>
  );
}

function Answers({
  field,
  current,
  disabled,
  onTint = false,
  onAnswer,
}: {
  field: TemplateField;
  current?: SpotDecision;
  disabled?: boolean;
  /** On the pink panel the paper fill already sets each option apart; no outline needed. */
  onTint?: boolean;
  onAnswer: (decision: SpotDecision) => void;
}) {
  return (
    <div role="group" aria-label="What is this?" className="grid gap-2">
      {choices(field).map((d) => {
        const Icon = ICON[d];
        const on = current === d;
        return (
          <button
            key={d}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onAnswer(d)}
            className={cn(
              "flex min-h-12 items-center gap-3 rounded-xs border px-3.5 py-2 text-left transition-colors disabled:cursor-default disabled:opacity-60",
              on
                ? "border-pen bg-pen-soft text-ink"
                : onTint
                  ? "border-transparent bg-paper text-ink hover:border-ink"
                  : "border-line-strong bg-surface text-ink hover:border-ink",
            )}
          >
            <Icon className={cn("size-5 shrink-0", on ? "text-pen" : "text-ink-muted")} />
            <span className="min-w-0 flex-1">
              <span className="block text-body font-semibold leading-snug">{SPOT_LABEL[d]}</span>
              <span className="block text-caption leading-snug text-ink-muted">{HINT[d]}</span>
            </span>
            {on ? <Check className="size-4 shrink-0 text-pen" strokeWidth={3} /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Asked on the step where an unsure space is used, in place of "Looks right". */
export function SpotQuestion({ field, runner }: { field: TemplateField; runner: LabRunner }) {
  const reason = field.spot?.reason ?? field.confidence_note;
  return (
    <section
      aria-label={`What is this? ${field.label}`}
      className="grid gap-3 border border-pink bg-pink-soft p-3 sm:p-4"
    >
      <div className="flex gap-2.5">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-pink-ink" />
        <div className="min-w-0">
          <p className="text-body font-semibold leading-snug text-ink">What is this?</p>
          {reason ? <p className="mt-0.5 text-caption leading-snug text-ink">{reason}</p> : null}
        </div>
      </div>
      <SpotPicture field={field} assetUrls={runner.lab.assetUrls} />
      <Answers
        field={field}
        disabled={runner.readOnly}
        onTint
        onAnswer={(d) => void runner.decide(field.id, d)}
      />
    </section>
  );
}

/** The field's menu: change the answer later. */
export function SpotMenu({ field, runner }: { field: TemplateField; runner: LabRunner }) {
  const current = runner.spots[field.id];
  if (!field.spot || !current || runner.readOnly) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="-my-1 -mr-1.5"
          aria-label={`What is this space? Change your answer for ${field.label}`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        <p className="px-2.5 pb-1 pt-1.5 text-micro font-medium uppercase tracking-wider text-ink-faint">
          What is this space?
        </p>
        {choices(field).map((d) => {
          const Icon = ICON[d];
          return (
            <DropdownMenuItem
              key={d}
              onSelect={() => void runner.decide(field.id, d)}
              className={cn(current === d && "font-semibold")}
            >
              <Icon />
              <span className="flex-1">{SPOT_LABEL[d]}</span>
              {current === d ? <Check className="ml-2" /> : null}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuItem onSelect={() => void runner.decide(field.id, null)}>
          <RotateCcw />
          Ask me again
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const DISMISS_KEY = (labId: string) => `stepwise:spots-later:${labId}`;
const DISMISS_EVENT = "stepwise:spots-later";

/** "Later" lasts for this browser tab's session; hidden while rendering on the server. */
function useLater(labId: string): [boolean, () => void] {
  const later = useSyncExternalStore(
    (notify) => {
      window.addEventListener(DISMISS_EVENT, notify);
      return () => window.removeEventListener(DISMISS_EVENT, notify);
    },
    () => window.sessionStorage.getItem(DISMISS_KEY(labId)) === "1",
    () => true,
  );
  const dismiss = useCallback(() => {
    window.sessionStorage.setItem(DISMISS_KEY(labId), "1");
    window.dispatchEvent(new Event(DISMISS_EVENT));
  }, [labId]);
  return [later, dismiss];
}

/**
 * When a lab with unsure spaces opens: offer to check them all now. A wrong guess about a
 * figure can change the steps, so early is better, but it never blocks working.
 */
export function SpotsPrompt({ runner }: { runner: LabRunner }) {
  const count = runner.unsure.length;
  const [later, dismiss] = useLater(runner.lab.id);
  // The queue is fixed when the review opens, so answering doesn't reorder it.
  const [queue, setQueue] = useState<TemplateField[] | null>(null);
  if (runner.readOnly || (count === 0 && !queue)) return null;
  return (
    <>
      {later || count === 0 ? null : (
        <div className="mb-8 flex flex-wrap items-center gap-x-3 gap-y-2.5 border border-pink bg-pink-soft px-4 py-3">
          <AlertTriangle className="size-4 shrink-0 text-pink-ink" />
          <p className="min-w-0 flex-1 basis-64 text-small leading-snug text-ink">
            Stepwise wasn&apos;t sure about {count === 1 ? "1 space" : `${count} spaces`} in this
            manual. Check {count === 1 ? "it" : "them"} now?{" "}
            <span className="text-ink-muted">About {Math.max(10, count * 10)} seconds.</span>
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setQueue(runner.unsure)}>
              Check now
            </Button>
            <Button size="sm" variant="ghost" onClick={dismiss}>
              Later
            </Button>
          </div>
        </div>
      )}
      <Dialog open={queue !== null} onOpenChange={(open) => (open ? null : setQueue(null))}>
        <DialogContent className="max-w-xl gap-4">
          {queue ? (
            <SpotReview runner={runner} queue={queue} onDone={() => setQueue(null)} />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One unsure space at a time, in manual order. */
function SpotReview({
  runner,
  queue,
  onDone,
}: {
  runner: LabRunner;
  queue: TemplateField[];
  onDone: () => void;
}) {
  const [at, setAt] = useState(0);
  const field = queue[at];
  const next = () => {
    if (at + 1 >= queue.length) onDone();
    else setAt(at + 1);
  };
  return field ? (
    <>
      <DialogHeader
        title="What is this?"
        description={
          <>
            <span className="font-mono text-micro tabular text-ink-faint">
              {at + 1} of {queue.length}
            </span>
            <span className="mx-1.5 text-ink-faint" aria-hidden="true">
              ·
            </span>
            {field.spot?.reason ?? field.confidence_note}
          </>
        }
      />
      <SpotPicture
        key={field.id}
        field={field}
        assetUrls={runner.lab.assetUrls}
        maxHeight="38dvh"
      />
      <Answers
        key={`a-${field.id}`}
        field={field}
        current={runner.spots[field.id]}
        onAnswer={(d) => {
          void runner.decide(field.id, d);
          next();
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" disabled={at === 0} onClick={() => setAt(at - 1)}>
          Back
        </Button>
        <Button variant="ghost" size="sm" onClick={next}>
          Not sure
        </Button>
      </div>
    </>
  ) : (
    <DialogHeader title="All checked" description="Your steps are up to date." />
  );
}

/** Spaces the student said are not inputs, listed under the steps so they can be restored. */
export function HiddenSpaces({ runner }: { runner: LabRunner }) {
  if (!runner.hidden.length) return null;
  return (
    // min-w-0: a long label must truncate, not widen the step list.
    <div className="min-w-0 border-t border-line pt-4">
      <p className="mb-1.5 px-2 text-small font-bold text-ink">Hidden answer spaces</p>
      <p className="mb-2 px-2 text-caption leading-snug text-ink-muted">
        You said these aren&apos;t something you fill in. Nothing is written there.
      </p>
      <ul className="grid gap-px">
        {runner.hidden.map((f) => (
          <li key={f.id} className="flex min-w-0 items-center gap-2 px-2 py-1.5">
            <EyeOff className="size-3.5 shrink-0 text-ink-faint" />
            <span className="min-w-0 flex-1 truncate text-small text-ink-muted">{f.label}</span>
            {runner.readOnly ? null : (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2"
                onClick={() => void runner.decide(f.id, null)}
              >
                Restore
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
