import { z } from "zod";

import { body, labRoute } from "@/server/http";
import { createImageUpload } from "@/server/labs";

const Input = z.object({ contentType: z.enum(["image/png", "image/jpeg", "application/json"]) });

export const POST = labRoute<{ labId: string }>(async ({ userId, request, params }) => {
  const { contentType } = await body(request, Input);
  return createImageUpload(userId, params.labId, contentType);
});
