import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { completeUpload } from "@/server/labs";

const Input = z.object({
  folderId: z.string().nullable(),
  name: z.string().max(120).optional(),
});

export const POST = userRoute<{ documentId: string }>(async ({ userId, request, params }) => {
  return completeUpload(userId, params.documentId, await body(request, Input));
});
