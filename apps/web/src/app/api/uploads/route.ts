import { z } from "zod";

import { forbidden } from "@/server/errors";
import { verifyTurnstile } from "@/server/guards";
import { body, userRoute } from "@/server/http";
import { createUpload } from "@/server/labs";

const Input = z.object({
  fileName: z.string().min(1).max(300),
  size: z.number().int().nonnegative(),
  turnstileToken: z.string().min(1, "Please complete the security check."),
});

export const POST = userRoute(async ({ userId, request }) => {
  const input = await body(request, Input);
  const ip = request.headers.get("cf-connecting-ip");
  if (!(await verifyTurnstile(input.turnstileToken, ip))) {
    throw forbidden("The security check failed. Refresh the page and try again.", "turnstile");
  }
  return createUpload(userId, input);
});
