import { z } from "zod";

import { body, labRoute } from "@/server/http";
import { finishLab } from "@/server/labs";

const Input = z.object({ pdfCopy: z.boolean().default(false) });

export const POST = labRoute<{ labId: string }>(async ({ userId, request, params }) =>
  finishLab(userId, params.labId, await body(request, Input)),
);
