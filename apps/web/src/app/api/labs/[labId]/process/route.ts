import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { retryProcessing, startProcessing } from "@/server/labs";

const Input = z.object({ mode: z.enum(["hosted", "byok"]), retry: z.boolean().optional() });

export const POST = userRoute<{ labId: string }>(async ({ userId, request, params }) => {
  const input = await body(request, Input);
  if (input.retry) await retryProcessing(userId, params.labId, input.mode);
  else await startProcessing(userId, params.labId, input.mode);
});
