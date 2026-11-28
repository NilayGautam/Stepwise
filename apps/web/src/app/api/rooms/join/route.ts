import { NextResponse } from "next/server";
import { z } from "zod";

import { body, toResponse } from "@/server/http";
import { joinRoom } from "@/server/rooms";

const Input = z.object({ code: z.string().max(40), answer: z.string().max(400) });

/** Joining, step two: the right answer opens the lab on this computer. */
export async function POST(request: Request) {
  try {
    const { code, answer } = await body(request, Input);
    return NextResponse.json(
      await joinRoom(code, answer, {
        ip: request.headers.get("cf-connecting-ip"),
        userAgent: request.headers.get("user-agent"),
      }),
    );
  } catch (error) {
    return toResponse(error);
  }
}
