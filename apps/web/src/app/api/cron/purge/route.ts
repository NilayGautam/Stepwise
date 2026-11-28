import { NextResponse } from "next/server";

import { safeEqual } from "@/server/crypto";
import { env } from "@/server/env";
import { purgeExpired } from "@/server/locker";

/** Daily trash purge, called by the Worker's cron trigger with the shared cron secret. */
export async function POST(request: Request) {
  const secret = env().CRON_SECRET;
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || !safeEqual(given, secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ purged: await purgeExpired() });
}
