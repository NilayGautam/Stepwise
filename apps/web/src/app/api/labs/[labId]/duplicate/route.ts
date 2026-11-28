import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { duplicateLab } from "@/server/labs";

const Input = z.object({ withAnswers: z.boolean() });

export const POST = userRoute<{ labId: string }>(async ({ userId, request, params }) => {
  const { withAnswers } = await body(request, Input);
  return { labId: await duplicateLab(userId, params.labId, withAnswers) };
});
