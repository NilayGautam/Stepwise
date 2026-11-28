"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

import { CopiedPage } from "./copied-page";

/**
 * A sample physics manual page, written the way real ones are: history, theory and equipment
 * notes around a few instructions, with some requirements buried far from the step they belong
 * to. Each step Stepwise writes points back at the sentences it came from, so pointing at a step
 * shows how little of the page it needed, and where the scattered details were.
 */
type Sentence = { id: string; text: string };

const PAGE: { heading: string; sentences: Sentence[] }[] = [
  {
    heading: "Background",
    sentences: [
      {
        id: "b1",
        text: "Legend has it that Galileo first noticed the regularity of a pendulum while watching a lamp swing in the cathedral at Pisa in 1583.",
      },
      {
        id: "b2",
        text: "Pendulum clocks went on to be the most accurate timekeepers in the world for nearly three centuries.",
      },
      {
        id: "b3",
        text: "For small displacements, a simple pendulum behaves as a harmonic oscillator whose period depends only on its length and the local gravitational acceleration.",
      },
      {
        id: "b4",
        text: "The length of a pendulum is always measured from the pivot to the center of mass of the bob, not to its bottom edge.",
      },
      {
        id: "b5",
        text: "The small-angle approximation behind this result holds well only for amplitudes below about 15 degrees.",
      },
    ],
  },
  {
    heading: "Equipment",
    sentences: [
      {
        id: "e1",
        text: "Each station has a retort stand, a clamp, a length of light string, a brass bob, a meter stick, and a digital stopwatch.",
      },
      {
        id: "e2",
        text: "The bobs are machined to a nominal mass of 50 g; small variations do not affect this experiment.",
      },
    ],
  },
  {
    heading: "Procedure",
    sentences: [
      { id: "p1", text: "Clamp the string so that the pendulum is 0.50 m long." },
      { id: "p2", text: "Pull the bob to one side and release it without pushing." },
      { id: "p3", text: "Time 10 complete oscillations and record the result." },
      { id: "p4", text: "Repeat the measurement for lengths of 0.75 m and 1.00 m." },
    ],
  },
  {
    heading: "Notes",
    sentences: [
      {
        id: "n1",
        text: "Timing many oscillations and dividing reduces the effect of your reaction time on each period.",
      },
      {
        id: "n2",
        text: "Report all times to the nearest 0.01 s, as read from the stopwatch.",
      },
      {
        id: "n3",
        text: "In the analysis, plot the square of the period against length; the slope of the best-fit line equals 4π² divided by g.",
      },
    ],
  },
];

const SENTENCE_COUNT = PAGE.reduce((n, p) => n + p.sentences.length, 0);

const STEPS: { title: string; input?: string; source: string[] }[] = [
  {
    title: "Set the string to 0.50 m, pivot to the center of the bob",
    source: ["p1", "b4"],
  },
  { title: "Pull the bob about 10° aside and let go, no push", source: ["p2", "b5"] },
  {
    title: "Time 10 full swings",
    input: "Time for 10 swings, s (to 0.01)",
    source: ["p3", "n2"],
  },
  { title: "Repeat at 0.75 m and 1.00 m", input: "Two more times, s", source: ["p4"] },
  { title: "Plot T² against length and find g from the slope", input: "g, m/s²", source: ["n3"] },
];

const USED = new Set(STEPS.flatMap((s) => s.source));
const PROCEDURE = new Set(PAGE.find((p) => p.heading === "Procedure")?.sentences.map((s) => s.id));
const BURIED = [...USED].filter((id) => !PROCEDURE.has(id)).length;

export function StepsDemo() {
  const [active, setActive] = useState(0);
  const lit = new Set(STEPS[active]?.source);
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
      <div>
        <ol className="border-t border-ink" aria-label="Steps Stepwise wrote for this page">
          {STEPS.map((step, i) => (
            <li key={step.title} className="border-b border-line">
              <button
                type="button"
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onClick={() => setActive(i)}
                aria-pressed={i === active}
                className="group grid w-full grid-cols-[2.5rem_minmax(0,1fr)] items-baseline gap-x-3 py-4 text-left focus-visible:outline-offset-[-2px]"
              >
                <span className="font-display text-body text-ink-faint tabular">{i + 1}</span>
                <span>
                  <span
                    className={cn(
                      "text-lead font-semibold leading-snug sm:text-title",
                      i === active ? "hl" : "text-ink",
                    )}
                  >
                    {step.title}
                  </span>
                  {step.input ? (
                    <span className="mt-3 flex items-end gap-3 text-caption text-ink-muted">
                      <span className="shrink-0">{step.input}</span>
                      <span className="h-6 w-28 border-b-[1.5px] border-ink" aria-hidden="true" />
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p className="mt-6 max-w-md text-body leading-relaxed text-ink-muted">
          This page has <span className="font-semibold text-ink">{SENTENCE_COUNT} sentences</span>.
          The five steps need <span className="font-semibold text-ink">{USED.size} of them</span>,
          and {BURIED === USED.size / 2 ? "half" : BURIED} of those came from Background and Notes,
          not the Procedure.
        </p>
      </div>
      <figure className="lg:sticky lg:top-10">
        <CopiedPage tilt={1}>
          <p className="text-center font-bold text-[#4a4a48]">
            Physics 101 · Lab 2: The Simple Pendulum
          </p>
          {PAGE.map((part) => (
            <div key={part.heading}>
              <p className="mt-4 font-bold text-[#5e5e5b]">{part.heading}</p>
              <p>
                {part.sentences.map((s) => (
                  <span key={s.id}>
                    <span className={cn("transition-colors duration-150", lit.has(s.id) && "hl")}>
                      {s.text}
                    </span>{" "}
                  </span>
                ))}
              </p>
            </div>
          ))}
        </CopiedPage>
        <figcaption className="mt-5 text-caption text-ink-muted">
          A sample physics manual. Point at a step to see the sentences it came from.
        </figcaption>
      </figure>
    </div>
  );
}
