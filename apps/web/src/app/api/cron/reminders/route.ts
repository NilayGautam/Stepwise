import { NextResponse } from "next/server";

import { safeEqual } from "@/server/crypto";
import { env } from "@/server/env";
import { sendDueReminders } from "@/server/reminders";

/** Due-date reminders, called every 30 minutes by the Worker's cron with the cron secret. */
export async function POST(request: Request) {
  const secret = env().CRON_SECRET;
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || !safeEqual(given, secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ sent: await sendDueReminders() });
}
