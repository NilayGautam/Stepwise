import "server-only";

import type { Provider } from "@stepwise/schema";
import { eq } from "drizzle-orm";

import { db } from "./db/client";
import { apiKey } from "./db/schema";
import { validateKey } from "./engine/client";
import { badRequest } from "./errors";
import { limit } from "./guards";
import { encryptApiKey, keyHint } from "./keys";

/** Providers students can use. A provider is added only after it passes the eval suite. */
export const SUPPORTED_PROVIDERS: { id: Provider; name: string; available: boolean }[] = [
  { id: "anthropic", name: "Anthropic (Claude)", available: true },
  { id: "openai", name: "OpenAI", available: false },
  { id: "google", name: "Google", available: false },
];

export async function keyInfo(userId: string) {
  const row = await db().query.apiKey.findFirst({ where: eq(apiKey.userId, userId) });
  return row
    ? {
        provider: row.provider,
        hint: row.hint,
        validatedAt: row.validatedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      }
    : null;
}

/** Encrypt, validate with the provider (through the engine), then store. Never logs the key. */
export async function saveKey(userId: string, provider: Provider, secret: string) {
  await limit(`apikey:${userId}`, 10, 3600);
  const supported = SUPPORTED_PROVIDERS.find((p) => p.id === provider && p.available);
  if (!supported) throw badRequest("That provider isn't supported yet.");
  const trimmed = secret.trim();
  if (trimmed.length < 20 || trimmed.length > 300 || /\s/.test(trimmed)) {
    throw badRequest("That doesn't look like an API key. Copy it again from your provider.");
  }
  if (provider === "anthropic" && !trimmed.startsWith("sk-ant-")) {
    throw badRequest("Anthropic API keys start with sk-ant-.");
  }
  const encrypted = await encryptApiKey(trimmed);
  const result = await validateKey({ provider, key: encrypted });
  if (!result.ok) {
    throw badRequest(
      result.message ?? "The provider rejected this key.",
      result.code ?? "invalid_key",
    );
  }
  const now = new Date();
  await db()
    .insert(apiKey)
    .values({ userId, provider, encrypted, hint: keyHint(trimmed), validatedAt: now })
    .onConflictDoUpdate({
      target: apiKey.userId,
      set: { provider, encrypted, hint: keyHint(trimmed), validatedAt: now, updatedAt: now },
    });
}

export async function deleteKey(userId: string) {
  await db().delete(apiKey).where(eq(apiKey.userId, userId));
}
