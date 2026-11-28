/**
 * How long a lab has left, counting passive waits once: steps that can be done during a wait
 * (spec/Tech.md, Fastest path) overlap it instead of adding to it.
 */
export type TimedStep = {
  id: string;
  kind: string;
  minutes: number | null;
  duringWait: string | null;
  /** The answers the step collects, so a lab can drop steps whose spaces the student hid. */
  fieldIds: string[];
};

/**
 * A lab's steps after its "What is this?" answers: an input step whose every space the student
 * said is not an input disappears (lib/spots.ts, applySpotDecisions).
 */
export function withoutHidden(steps: TimedStep[], hidden: ReadonlySet<string>): TimedStep[] {
  if (hidden.size === 0) return steps;
  return steps.filter(
    (s) => !(s.kind === "input" && s.fieldIds.length && s.fieldIds.every((f) => hidden.has(f))),
  );
}

export function minutesLeft(steps: TimedStep[], done: ReadonlySet<string>): number | null {
  const remaining = steps.filter((s) => !done.has(s.id));
  if (!remaining.some((s) => s.minutes)) return null;
  const openWaits = new Set(remaining.filter((s) => s.kind === "wait").map((s) => s.id));
  const overlapping = new Map<string, number>();
  let total = 0;
  for (const s of remaining) {
    const m = s.minutes ?? 0;
    if (s.duringWait && openWaits.has(s.duringWait)) {
      overlapping.set(s.duringWait, (overlapping.get(s.duringWait) ?? 0) + m);
    } else if (!openWaits.has(s.id)) {
      total += m;
    }
  }
  for (const s of remaining) {
    if (openWaits.has(s.id)) total += Math.max(s.minutes ?? 0, overlapping.get(s.id) ?? 0);
  }
  return total;
}

/** "about 8 min", "about 35 min", "about 1 h 20 min". Rounded so it doesn't look precise. */
export function formatMinutes(minutes: number): string {
  const rounded = minutes < 10 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5;
  if (rounded < 60) return `about ${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? `about ${h} h ${m} min` : `about ${h} h`;
}

export function timedSteps(
  sections: {
    steps: {
      id: string;
      kind: string;
      duration_minutes?: number | null;
      during_wait?: string | null;
      field_ids?: string[];
    }[];
  }[],
): TimedStep[] {
  return sections.flatMap((sec) =>
    sec.steps.map((s) => ({
      id: s.id,
      kind: s.kind,
      minutes: s.duration_minutes ?? null,
      duringWait: s.during_wait ?? null,
      fieldIds: s.field_ids ?? [],
    })),
  );
}
