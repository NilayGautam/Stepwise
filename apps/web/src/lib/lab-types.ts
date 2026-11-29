import type { Section, TemplateField } from "@stepwise/schema";

import type { SpotDecision } from "./spots";
import type { LabStatus } from "./status";
import type { FieldValue } from "./values";

export type TemplateView = {
  id: string;
  status: "processing" | "ready" | "failed";
  format: "docx" | "pdf";
  title: string | null;
  pageCount: number | null;
  totalSections: number | null;
  sections: Section[];
  failure: { cause: string; code: string; message: string; retryable: boolean } | null;
  /** How the last run was paid for (set when it failed), so a retry uses the same. */
  lastRunMode: "hosted" | "byok" | null;
};

export type StoredValue = { value: FieldValue | null; calculated: boolean; confirmed: boolean };

export type RenderInfo = {
  id: string;
  version: number;
  format: "docx" | "pdf";
  fileName: string;
  sizeBytes: number;
  createdAt: string;
};

export type LabState = {
  id: string;
  name: string;
  folderId: string | null;
  status: LabStatus;
  calculationsAllowed: boolean;
  currentStepId: string | null;
  document: { fileName: string; format: "docx" | "pdf" };
  template: TemplateView | null;
  values: Record<string, StoredValue>;
  imageUrls: Record<string, string>;
  strokeUrls: Record<string, string>;
  assetUrls: Record<string, string>;
  spots: Record<string, SpotDecision>;
  doneSteps: string[];
  renders: RenderInfo[];
};

export type FlatStep = {
  step: Section["steps"][number];
  section: Section;
  index: number;
  /** The answers this step collects. */
  fields: TemplateField[];
  /**
   * Answers from an earlier section that this step only uses (a calculation's inputs, say),
   * with the index of the step that collects each one.
   */
  uses: { field: TemplateField; home: number }[];
};

export const PHASE_LABEL: Record<Section["phase"], string> = {
  pre_lab: "Before lab",
  in_lab: "At the bench",
  post_lab: "After lab",
  reference: "Background",
};

export function flattenSteps(sections: Section[]): FlatStep[] {
  const fields = new Map<string, TemplateField>();
  const sectionOf = new Map<string, string>();
  for (const s of sections) {
    for (const f of s.fields) {
      fields.set(f.id, f);
      sectionOf.set(f.id, s.id);
    }
  }
  const home = new Map<string, number>(); // field id -> the first step that lists it
  const out: FlatStep[] = [];
  for (const section of sections) {
    for (const step of section.steps) {
      const index = out.length;
      const item: FlatStep = { step, section, index, fields: [], uses: [] };
      for (const id of step.field_ids) {
        const field = fields.get(id);
        if (!field) continue;
        const first = home.get(id);
        // An answer collected in an earlier section is only used here. Listed again in its own
        // section (a "repeat for trials 2 and 3" step), it is still collected here.
        if (first !== undefined && sectionOf.get(id) !== section.id) {
          item.uses.push({ field, home: first });
        } else {
          item.fields.push(field);
          if (first === undefined) home.set(id, index);
        }
      }
      out.push(item);
    }
  }
  return out;
}
