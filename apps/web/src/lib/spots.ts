import type { Section, TemplateField } from "@stepwise/schema";

/**
 * "What is this?" for unsure answer spaces (spec/Tech.md; ADR 0010).
 *
 * The shared template is never changed. A lab's decisions are applied on top of it wherever the
 * lab is shown, saved, or rendered, so the runner, the server, and Finish all agree.
 */
export type SpotDecision = "input" | "image" | "not_input";

export const SPOT_DECISIONS: readonly SpotDecision[] = ["input", "image", "not_input"];

export const SPOT_LABEL: Record<SpotDecision, string> = {
  input: "I write here",
  image: "I draw or attach a picture here",
  not_input: "Not something I fill in",
};

export type DecidedSections = {
  sections: Section[];
  /** Answer spaces the student said are not inputs, in manual order, so they can be restored. */
  hidden: TemplateField[];
};

/** Whether a decision is allowed for this field. */
export function decisionAllowed(field: TemplateField, decision: SpotDecision): boolean {
  if (!field.spot) return false;
  return decision !== "image" || field.spot.can_hold_image;
}

function asDecided(field: TemplateField, decision: SpotDecision | undefined): TemplateField {
  if (decision === "input" && field.type === "image") {
    // Stepwise guessed a picture; the student writes here instead. Every space that can hold a
    // picture can hold text too.
    return { ...field, type: "text", multiline: true, confidence: "high", confidence_note: null };
  }
  if (decision === "input") return { ...field, confidence: "high", confidence_note: null };
  if (decision === "image" && field.spot?.can_hold_image) {
    return {
      ...field,
      type: "image",
      confidence: "high",
      confidence_note: null,
      multiline: false,
      number: null,
      choice: null,
      table: null,
      formula: null,
    };
  }
  return field;
}

/**
 * Apply a lab's decisions: "input" confirms a field, "image" makes it an image input, and
 * "not_input" hides it. A step left with no fields that only existed to collect them disappears.
 */
export function applySpotDecisions(
  sections: Section[],
  decisions: Readonly<Record<string, SpotDecision>>,
): DecidedSections {
  if (Object.keys(decisions).length === 0) return { sections, hidden: [] };
  // Steps can collect fields of earlier sections, so find every hidden field first.
  const hidden = sections.flatMap((s) =>
    s.fields.filter((f) => f.spot && decisions[f.id] === "not_input"),
  );
  const gone = new Set(hidden.map((f) => f.id));
  const out = sections.map((section) => {
    const fields = section.fields
      .filter((f) => !gone.has(f.id))
      .map((f) => (f.spot ? asDecided(f, decisions[f.id]) : f));
    const steps = section.steps.flatMap((step) => {
      if (!step.field_ids.some((id) => gone.has(id))) return [step];
      const ids = step.field_ids.filter((id) => !gone.has(id));
      if (ids.length === 0 && step.kind === "input") return [];
      return [{ ...step, field_ids: ids }];
    });
    return { ...section, fields, steps };
  });
  return { sections: out, hidden };
}

/** Unsure answer spaces the student hasn't answered yet, in manual order. */
export function openSpots(
  sections: Section[],
  decisions: Readonly<Record<string, SpotDecision>>,
): TemplateField[] {
  return sections.flatMap((s) => s.fields.filter((f) => f.spot && !decisions[f.id]));
}
