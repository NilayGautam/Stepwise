import { eq, sql } from "drizzle-orm";
import { jsonb, pgTable, serial } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb } from "./client";

/**
 * Regression: answers that look like JSON ("12.5", "true", "null") must come back exactly as
 * stored, not re-parsed into numbers, booleans, or null.
 */
const url = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/stepwise_test";
const database = createDb(url, { max: 1, perRequest: false });
const roundtrip = pgTable("jsonb_roundtrip", { id: serial("id").primaryKey(), v: jsonb("v") });

beforeAll(async () => {
  await database.execute(
    sql`create table if not exists jsonb_roundtrip (id serial primary key, v jsonb)`,
  );
});

afterAll(async () => {
  await database.execute(sql`drop table if exists jsonb_roundtrip`);
  await database.$client.end();
});

describe("jsonb values round-trip exactly through Drizzle", () => {
  const cases: unknown[] = [
    "12.5",
    "true",
    "null",
    "0",
    '{"a":1}',
    "Sample answer",
    12.5,
    { selected: ["yes"] },
    { cells: { trial_1: { mass: "0.5104" } } },
  ];

  it.each(cases.map((c) => [JSON.stringify(c), c] as const))("%s", async (_label, value) => {
    const [row] = await database.insert(roundtrip).values({ v: value }).returning();
    expect(row?.v).toEqual(value);
    const [read] = await database
      .select()
      .from(roundtrip)
      .where(eq(roundtrip.id, row?.id ?? 0));
    expect(read?.v).toEqual(value);
  });
});
