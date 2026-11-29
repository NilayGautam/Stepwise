import "server-only";

import { timedSteps, type TimedStep } from "@/lib/lab-time";

import type { Section, TemplateField } from "@stepwise/schema";
import { asc, desc, eq, inArray } from "drizzle-orm";

import { db } from "./db/client";
import { processingRun, template, templateSection, type TemplateFailure } from "./db/schema";

export type TemplateView = {
  id: string;
  status: "processing" | "ready" | "failed";
  format: "docx" | "pdf";
  title: string | null;
  pageCount: number | null;
  totalSections: number | null;
  sections: Section[];
  failure: TemplateFailure | null;
  /** How the last run was paid for, so a retry uses the same: the free allowance or a key. */
  lastRunMode: "hosted" | "byok" | null;
};

/** A template as students see it: published sections so far, in order. */
export async function templateView(templateId: string): Promise<TemplateView | null> {
  const database = db();
  const row = await database.query.template.findFirst({ where: eq(template.id, templateId) });
  if (!row) return null;
  let sections: Section[];
  if (row.status === "ready" && row.template) {
    sections = row.template.sections;
  } else {
    const rows = await database
      .select({ section: templateSection.section })
      .from(templateSection)
      .where(eq(templateSection.templateId, templateId))
      .orderBy(asc(templateSection.index));
    // Only a contiguous prefix is shown, so the runner never has a gap (spec: in-order publishing).
    sections = [];
    for (const [i, r] of rows.entries()) {
      if (r.section.index !== i) break;
      sections.push(r.section);
    }
  }
  const [lastRun] =
    row.status === "failed"
      ? await database
          .select({ mode: processingRun.mode })
          .from(processingRun)
          .where(eq(processingRun.templateId, templateId))
          .orderBy(desc(processingRun.startedAt))
          .limit(1)
      : [];
  return {
    id: row.id,
    status: row.status,
    format: row.format,
    title: row.title,
    pageCount: row.pageCount,
    totalSections: row.totalSections,
    sections,
    failure: row.failure,
    lastRunMode: lastRun?.mode ?? null,
  };
}

export function fieldsById(sections: Section[]): Map<string, TemplateField> {
  const out = new Map<string, TemplateField>();
  for (const s of sections) for (const f of s.fields) out.set(f.id, f);
  return out;
}

export function stepCount(sections: Section[]): number {
  return sections.reduce((n, s) => n + s.steps.length, 0);
}

/** Total steps per template, for progress on lab cards. */
/** Every published step of each template, with what's needed to estimate time left. */
export async function templateSteps(templateIds: string[]): Promise<Map<string, TimedStep[]>> {
  const out = new Map<string, TimedStep[]>();
  if (templateIds.length === 0) return out;
  const rows = await db()
    .select({ templateId: templateSection.templateId, section: templateSection.section })
    .from(templateSection)
    .where(inArray(templateSection.templateId, templateIds))
    .orderBy(templateSection.index);
  for (const r of rows) {
    out.set(r.templateId, [...(out.get(r.templateId) ?? []), ...timedSteps([r.section])]);
  }
  return out;
}
