import "server-only";

import { eq, sql } from "drizzle-orm";

import { db } from "./db/client";
import { rateLimit } from "./db/schema";
import { env } from "./env";

/** Verify a Cloudflare Turnstile token (bot protection on sign-up and upload). */
export async function verifyTurnstile(token: string | null | undefined, ip?: string | null) {
  if (!token) return false;
  const body = new FormData();
  body.set("secret", env().TURNSTILE_SECRET_KEY);
  body.set("response", token);
  if (ip) body.set("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body,
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { success?: boolean };
  return data.success === true;
}

export class RateLimitedError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("Too many requests");
  }
}

/** Fixed-window rate limit backed by Postgres. Throws RateLimitedError when exceeded. */
export async function limit(key: string, max: number, windowSeconds: number): Promise<void> {
  const database = db();
  const now = new Date();
  const [row] = await database
    .insert(rateLimit)
    .values({ key, count: 1, windowStart: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${rateLimit.windowStart} < now() - make_interval(secs => ${windowSeconds}) then 1 else ${rateLimit.count} + 1 end`,
        windowStart: sql`case when ${rateLimit.windowStart} < now() - make_interval(secs => ${windowSeconds}) then now() else ${rateLimit.windowStart} end`,
      },
    })
    .returning();
  if (row && row.count > max) {
    const elapsed = (now.getTime() - row.windowStart.getTime()) / 1000;
    throw new RateLimitedError(Math.max(1, Math.ceil(windowSeconds - elapsed)));
  }
}

export async function resetLimit(key: string): Promise<void> {
  await db().delete(rateLimit).where(eq(rateLimit.key, key));
}
