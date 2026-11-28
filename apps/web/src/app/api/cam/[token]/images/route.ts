import { z } from "zod";

import { camRoute } from "@/server/cam-route";
import { body } from "@/server/http";
import { camUploadTarget } from "@/server/phone";

const Input = z.object({ contentType: z.enum(["image/png", "image/jpeg", "application/json"]) });

/** An upload URL for a photo, or for a drawing's strokes. */
export const POST = camRoute<{ token: string }>(async ({ request, params, meta }) => {
  const { contentType } = await body(request, Input);
  return camUploadTarget(params.token, contentType, meta);
});
