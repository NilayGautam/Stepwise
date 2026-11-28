import { NextResponse } from "next/server";

import { toResponse } from "@/server/http";
import { leaveRoom } from "@/server/rooms";

/** "Done on this computer": end this computer's visit to the room. */
export async function POST() {
  try {
    await leaveRoom();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toResponse(error);
  }
}
