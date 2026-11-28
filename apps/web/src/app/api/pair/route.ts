import { NextResponse } from "next/server";

import { toResponse } from "@/server/http";
import { pairingStatus, startPairing } from "@/server/pairing";

/** The shared computer: ask to be approved from the owner's phone. */
export async function POST(request: Request) {
  try {
    return NextResponse.json(
      await startPairing({
        ip: request.headers.get("cf-connecting-ip"),
        userAgent: request.headers.get("user-agent"),
      }),
    );
  } catch (error) {
    return toResponse(error);
  }
}

/** The shared computer: has the phone approved it yet? */
export async function GET(request: Request) {
  try {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    return NextResponse.json(await pairingStatus(id.slice(0, 80)));
  } catch (error) {
    return toResponse(error);
  }
}
