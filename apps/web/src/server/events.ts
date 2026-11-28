import "server-only";

import type { EngineEvent, Usage } from "@stepwise/schema";
import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "./db/client";
import { processingRun, template, templateSection } from "./db/schema";

/**
 * Apply an engine event. Every handler is idempotent: the engine may redeliver events,
 * and a retried job re-sends the sections it already published.
 */
export async function applyEngineEvent(event: EngineEvent): Promise<void> {
  const database = db();
  switch (event.type) {
    case "outline_ready": {
      await database
        .update(template)
        .set({
          title: event.title,
          pageCount: event.page_count ?? null,
          totalSections: event.section_titles.length,
        })
        .where(eq(template.id, event.template_id));
      return;
    }
    case "section_published": {
      // Published sections are frozen: never overwrite one that already exists.
      await database
        .insert(templateSection)
        .values({
          templateId: event.template_id,
          index: event.section.index,
          section: event.section,
        })
        .onConflictDoNothing();
      await database
        .update(template)
        .set({
          totalSections: event.total_sections,
          publishedSections: sql`(select count(*) from ${templateSection} where ${templateSection.templateId} = ${event.template_id})::int`,
        })
        .where(eq(template.id, event.template_id));
      return;
    }
    case "completed": {
      await database
        .update(template)
        .set({
          status: "ready",
          title: event.template.title,
          outline: event.template.outline,
          template: event.template,
          totalSections: event.template.sections.length,
          publishedSections: event.template.sections.length,
          pageCount: event.template.document.page_count ?? null,
          failure: null,
          completedAt: new Date(),
        })
        .where(eq(template.id, event.template_id));
      await finishRun(event.template_id, "done", event.usage);
      return;
    }
    case "failed": {
      await database
        .update(template)
        .set({
          status: "failed",
          failure: {
            cause: event.cause,
            code: event.code,
            message: event.message,
            retryable: event.retryable,
          },
        })
        .where(and(eq(template.id, event.template_id), sql`${template.status} <> 'ready'`));
      await finishRun(event.template_id, "failed", event.usage);
      return;
    }
  }
}

async function finishRun(templateId: string, status: string, usage: Usage[]) {
  const database = db();
  const [run] = await database
    .select()
    .from(processingRun)
    .where(and(eq(processingRun.templateId, templateId), eq(processingRun.status, "running")))
    .orderBy(desc(processingRun.startedAt))
    .limit(1);
  if (!run) return;
  const cost = usage.reduce((sum, u) => sum + u.cost_usd, 0);
  await database
    .update(processingRun)
    .set({ status, usage, costUsd: cost, finishedAt: new Date() })
    .where(eq(processingRun.id, run.id));
}
