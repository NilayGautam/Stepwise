/** A lab's step as the Locker counts it (progress, and steps hidden by "What is this?"). */
export type TimedStep = {
  id: string;
  kind: string;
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

export function timedSteps(
  sections: {
    steps: {
      id: string;
      kind: string;
      field_ids?: string[];
    }[];
  }[],
): TimedStep[] {
  return sections.flatMap((sec) =>
    sec.steps.map((s) => ({
      id: s.id,
      kind: s.kind,
      fieldIds: s.field_ids ?? [],
    })),
  );
}
