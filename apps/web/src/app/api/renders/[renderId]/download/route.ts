import { NextResponse } from "next/server";

import { currentSession } from "@/server/auth";
import { toResponse } from "@/server/http";
import { renderDownloadUrl } from "@/server/labs";
import { currentRoomSession } from "@/server/rooms";

/** Download a filled file: for the lab's owner, or a computer that joined the lab's room. */
export async function GET(_request: Request, context: { params: Promise<{ renderId: string }> }) {
  try {
    const { renderId } = await context.params;
    const session = await currentSession();
    const room = session ? null : await currentRoomSession();
    const url = await renderDownloadUrl(
      session?.user.id ?? room?.ownerId ?? null,
      renderId,
      room?.labId,
    );
    return NextResponse.redirect(url, 302);
  } catch (error) {
    return toResponse(error);
  }
}
