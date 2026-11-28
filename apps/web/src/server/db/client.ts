import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql };

type CloudflareEnv = { HYPERDRIVE?: { connectionString: string } };

const globalForDb = globalThis as unknown as { stepwiseDb?: Db; stepwiseTables?: string };
/** The tables this build knows. Route bundles each load their own copy of the schema module. */
const tables = Object.keys(schema).sort().join(",");

function connectionString(): { url: string; perRequest: boolean } {
  try {
    const { env } = getCloudflareContext() as unknown as { env: CloudflareEnv };
    if (env.HYPERDRIVE?.connectionString && process.env.NODE_ENV === "production") {
      // Hyperdrive pools connections at the edge; a client per request is the recommended use.
      return { url: env.HYPERDRIVE.connectionString, perRequest: true };
    }
  } catch {
    // Not running inside a Cloudflare request context (local Node, tests, scripts).
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return { url, perRequest: false };
}

/**
 * postgres.js parses json/jsonb itself and Drizzle parses again, which turns a stored answer like
 * "12.5" or "true" into a number or boolean. Let the driver pass JSON through as text so Drizzle
 * serializes and parses exactly once.
 */
const jsonAsText = {
  to: 3802,
  from: [114, 3802],
  serialize: (value: unknown) => value,
  parse: (value: string) => value,
};

export function createDb(url: string, options: { max: number; perRequest: boolean }): Db {
  return drizzle(
    postgres(url, {
      max: options.max,
      types: { jsonAsText },
      ...(options.perRequest ? { fetch_types: false, prepare: false } : {}),
    }),
    { schema },
  );
}

export function db(): Db {
  const { url, perRequest } = connectionString();
  if (perRequest) return createDb(url, { max: 5, perRequest: true });
  // In development a reloaded schema module (a new table) needs a client that knows about it.
  if (globalForDb.stepwiseDb && globalForDb.stepwiseTables !== tables) {
    void globalForDb.stepwiseDb.$client.end({ timeout: 5 });
    globalForDb.stepwiseDb = undefined;
  }
  globalForDb.stepwiseTables = tables;
  globalForDb.stepwiseDb ??= createDb(url, { max: 10, perRequest: false });
  return globalForDb.stepwiseDb;
}
