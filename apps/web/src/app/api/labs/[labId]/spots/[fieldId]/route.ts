import { z } from "zod";

import { body, labRoute } from "@/server/http";
import { setSpotDecision } from "@/server/labs";

const Input = z.object({ decision: z.enum(["input", "image", "not_input"]).nullable() });

/** The student's answer to "What is this?" for one unsure answer space (spec/Tech.md). */
export const PUT = labRoute<{ labId: string; fieldId: string }>(
  async ({ userId, request, params }) => {
    const { decision } = await body(request, Input);
    await setSpotDecision(userId, params.labId, params.fieldId, decision);
  },
);
