import "server-only";

import { NextResponse } from "next/server";
import { z } from "zod";

import { labActor } from "./access";
import { UnauthorizedError, userIdOrThrow } from "./auth";
import { AppError } from "./errors";
import { RateLimitedError } from "./guards";

export type ApiError = { error: { code: string; message: string } };

function errorResponse(status: number, code: string, message: string, headers?: HeadersInit) {
  return NextResponse.json<ApiError>({ error: { code, message } }, { status, headers });
}

export function toResponse(error: unknown): NextResponse {
  if (error instanceof UnauthorizedError) {
    return errorResponse(401, "unauthorized", "Sign in to continue.");
  }
  if (error instanceof AppError) return errorResponse(error.status, error.code, error.message);
  if (error instanceof RateLimitedError) {
    return errorResponse(429, "rate_limited", "Too many requests. Try again in a little while.", {
      "Retry-After": String(error.retryAfterSeconds),
    });
  }
  if (error instanceof z.ZodError) {
    return errorResponse(400, "invalid_request", error.issues[0]?.message ?? "Invalid request.");
  }
  console.error(error);
  return errorResponse(500, "internal", "Something went wrong. Please try again.");
}

type Context<P> = { params: Promise<P> };

/** A JSON route for a signed-in user, with consistent error handling. */
export function userRoute<P = Record<string, string>>(
  handler: (ctx: { userId: string; request: Request; params: P }) => Promise<unknown>,
) {
  return async (request: Request, context: Context<P>): Promise<Response> => {
    try {
      const userId = await userIdOrThrow();
      const result = await handler({ userId, request, params: await context.params });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (error) {
      return toResponse(error);
    }
  };
}

/**
 * A JSON route on one lab, for its owner or for a computer that joined the lab's room
 * (spec/Tech.md, Room codes). ``userId`` is the lab owner's id either way.
 */
export function labRoute<P extends { labId: string }>(
  handler: (ctx: {
    userId: string;
    guest: boolean;
    request: Request;
    params: P;
  }) => Promise<unknown>,
) {
  return async (request: Request, context: Context<P>): Promise<Response> => {
    try {
      const params = await context.params;
      const actor = await labActor(params.labId);
      const result = await handler({ ...actor, request, params });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (error) {
      return toResponse(error);
    }
  };
}

export async function body<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw new AppError(400, "invalid_json", "The request body must be JSON.");
  }
  return schema.parse(json);
}
