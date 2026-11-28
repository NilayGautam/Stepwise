import { z } from "zod";

import { body, labRoute } from "@/server/http";
import { setStepDone } from "@/server/labs";

const Input = z.object({ done: z.boolean() });

export const PUT = labRoute<{ labId: string; stepId: string }>(
  async ({ userId, request, params }) => {
    const { done } = await body(request, Input);
    await setStepDone(userId, params.labId, params.stepId, done);
  },
);
