import "server-only";

import { and, eq, gte, ne, sql } from "drizzle-orm";

import { db } from "./db/client";
import { apiKey, processingRun } from "./db/schema";
import { env } from "./env";

export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export type Allowance = {
  used: number;
  limit: number;
  remaining: number;
  resetsAt: string;
  hostedAvailable: boolean;
  key: { provider: string; hint: string } | null;
};

/**
 * Free hosted labs used this calendar month (UTC): manuals prepared, or being prepared, on the
 * hosted allowance. A run that failed doesn't use a free lab, so a manual that failed and was
 * retried counts once, when a run of it is under way or done. Reused templates never count.
 */
export async function allowance(userId: string): Promise<Allowance> {
  const database = db();
  const start = monthStart();
  const [row] = await database
    .select({ used: sql<number>`count(distinct ${processingRun.templateId})::int` })
    .from(processingRun)
    .where(
      and(
        eq(processingRun.userId, userId),
        eq(processingRun.countsTowardAllowance, true),
        ne(processingRun.status, "failed"),
        gte(processingRun.startedAt, start),
      ),
    );
  const used = row?.used ?? 0;
  const limit = env().FREE_LABS_PER_MONTH;
  const key = await database.query.apiKey.findFirst({ where: eq(apiKey.userId, userId) });
  const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    resetsAt: next.toISOString(),
    hostedAvailable: await hostedAvailable(),
    key: key ? { provider: key.provider, hint: key.hint } : null,
  };
}

/** The global hosted-AI kill switch: false once this month's spend reaches the budget. */
export async function hostedAvailable(): Promise<boolean> {
  const [row] = await db()
    .select({ spend: sql<number>`coalesce(sum(${processingRun.costUsd}), 0)::float` })
    .from(processingRun)
    .where(and(eq(processingRun.mode, "hosted"), gte(processingRun.startedAt, monthStart())));
  const spend = row?.spend ?? 0;
  const budget = env().HOSTED_MONTHLY_BUDGET_USD;
  if (spend >= budget * 0.5) {
    console.warn(`[budget] hosted AI spend this month is $${spend.toFixed(2)} of $${budget}`);
  }
  return spend < budget;
}
