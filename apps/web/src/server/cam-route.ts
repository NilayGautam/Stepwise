import "server-only";

import { NextResponse } from "next/server";

import { toResponse } from "./http";

type Meta = { ip: string | null; userAgent: string | null };

/**
 * A JSON route for a phone camera link. No account: the token in the path and the phone's
 * cookie are checked by server/phone.ts.
 */
export function camRoute<P extends { token: string }>(
  handler: (ctx: { request: Request; params: P; meta: Meta }) => Promise<unknown>,
) {
  return async (request: Request, context: { params: Promise<P> }): Promise<Response> => {
    try {
      const params = await context.params;
      const meta = {
        ip: request.headers.get("cf-connecting-ip"),
        userAgent: request.headers.get("user-agent"),
      };
      const result = await handler({ request, params, meta });
      return NextResponse.json(result ?? { ok: true }, {
        headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
      });
    } catch (error) {
      return toResponse(error);
    }
  };
}
