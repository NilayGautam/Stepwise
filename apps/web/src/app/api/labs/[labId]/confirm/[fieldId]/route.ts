import { z } from "zod";

import { body, labRoute } from "@/server/http";
import { confirmField } from "@/server/labs";

const Input = z.object({ confirmed: z.boolean() });

export const PUT = labRoute<{ labId: string; fieldId: string }>(
  async ({ userId, request, params }) => {
    const { confirmed } = await body(request, Input);
    await confirmField(userId, params.labId, params.fieldId, confirmed);
  },
);
