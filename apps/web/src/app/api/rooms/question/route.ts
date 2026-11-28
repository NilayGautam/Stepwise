import { NextResponse } from "next/server";
import { z } from "zod";

import { body, toResponse } from "@/server/http";
import { roomQuestion } from "@/server/rooms";

const Input = z.object({ code: z.string().max(40) });

/** Joining, step one: a room code shows the owner's secret question. No sign-in needed. */
export async function POST(request: Request) {
  try {
    const { code } = await body(request, Input);
    return NextResponse.json(await roomQuestion(code, request.headers.get("cf-connecting-ip")));
  } catch (error) {
    return toResponse(error);
  }
}
