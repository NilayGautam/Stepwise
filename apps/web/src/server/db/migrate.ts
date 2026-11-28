/** Applies pending migrations from ./drizzle. Run with `pnpm db:migrate`. */
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

config({ path: ".env.local" });

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const client = postgres(url, { max: 1, onnotice: () => undefined });
await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
await client.end();
console.log("Database is up to date.");
