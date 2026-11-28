import type { EventEnvelope } from "@stepwise/schema";
import { NextResponse } from "next/server";

import { SIGNATURE_HEADER, verify } from "@/server/engine/signing";
import { env } from "@/server/env";
import { applyEngineEvent } from "@/server/events";

/** Signed webhook from the engine (spec/Tech.md, Pipeline steps 6 and 7). */
export async function POST(request: Request) {
  const raw = await request.text();
  const ok = await verify(env().ENGINE_SHARED_SECRET, raw, request.headers.get(SIGNATURE_HEADER));
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let envelope: EventEnvelope;
  try {
    envelope = JSON.parse(raw) as EventEnvelope;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  await applyEngineEvent(envelope.event);
  return NextResponse.json({ ok: true });
}
