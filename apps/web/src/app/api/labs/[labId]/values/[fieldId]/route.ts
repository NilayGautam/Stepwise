import { z } from "zod";

import { body, labRoute } from "@/server/http";
import { saveValue } from "@/server/labs";

const Input = z.object({ value: z.unknown(), calculated: z.boolean().optional() });

export const PUT = labRoute<{ labId: string; fieldId: string }>(
  async ({ userId, request, params }) => {
    await saveValue(userId, params.labId, params.fieldId, await body(request, Input));
  },
);
