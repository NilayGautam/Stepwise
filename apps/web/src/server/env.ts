import "server-only";

import { z } from "zod";

/**
 * Server configuration. On Cloudflare Workers, vars and secrets populate process.env
 * (nodejs_compat); locally, Next.js loads .env.local.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url(),
  DATABASE_URL: z.string().optional(),

  BETTER_AUTH_SECRET: z.string().min(32),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  AZURE_STORAGE_ACCOUNT: z.string(),
  AZURE_STORAGE_KEY: z.string(),
  AZURE_BLOB_ENDPOINT: z.url(),
  AZURE_QUEUE_ENDPOINT: z.url(),
  AZURE_BLOB_CONTAINER: z.string().default("stepwise"),
  AZURE_QUEUE_NAME: z.string().default("ingest-jobs"),

  ENGINE_URL: z.url(),
  ENGINE_SHARED_SECRET: z.string().min(32),

  KEK_ID: z.string(),
  KEK_PUBLIC_KEY_PEM: z.string(),

  TURNSTILE_SITE_KEY: z.string(),
  TURNSTILE_SECRET_KEY: z.string(),

  EMAIL_MODE: z.enum(["dev", "resend"]).default("dev"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Stepwise <no-reply@stepwise.local>"),

  FREE_LABS_PER_MONTH: z.coerce.number().int().min(0).default(3),
  HOSTED_MONTHLY_BUDGET_USD: z.coerce.number().min(0).default(50),
  CRON_SECRET: z.string().min(16).optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  cached ??= schema.parse(process.env);
  return cached;
}
