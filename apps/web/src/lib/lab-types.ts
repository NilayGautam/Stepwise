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
  fields: TemplateField[];
};

export const PHASE_LABEL: Record<Section["phase"], string> = {
  pre_lab: "Before lab",
  in_lab: "At the bench",
  post_lab: "After lab",
  reference: "Background",
};

export function flattenSteps(sections: Section[]): FlatStep[] {
  const fields = new Map<string, TemplateField>();
  for (const s of sections) for (const f of s.fields) fields.set(f.id, f);
  const out: FlatStep[] = [];
  for (const section of sections) {
    for (const step of section.steps) {
      out.push({
        step,
        section,
        index: out.length,
        fields: step.field_ids
          .map((id) => fields.get(id))
          .filter((f): f is TemplateField => f !== undefined),
      });
    }
  }
  return out;
}
