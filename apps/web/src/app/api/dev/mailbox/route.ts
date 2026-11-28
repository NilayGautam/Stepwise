import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";

import { db } from "@/server/db/client";
import { devMailbox } from "@/server/db/schema";
import { env } from "@/server/env";

/** Development only: the emails that would have been sent. Used by the E2E tests. */
export async function GET(request: Request) {
  if (env().NODE_ENV === "production" || env().EMAIL_MODE !== "dev") {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const to = new URL(request.url).searchParams.get("to");
  const rows = await db().select().from(devMailbox).orderBy(desc(devMailbox.createdAt)).limit(20);
  return NextResponse.json({ emails: to ? rows.filter((r) => r.to === to) : rows });
}
