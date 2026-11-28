import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { moveItem } from "@/server/locker";

const Input = z.object({
  item: z.object({ type: z.enum(["lab", "folder"]), id: z.string() }),
  folderId: z.string().nullable(),
  afterId: z.string().nullable().optional(),
  beforeId: z.string().nullable().optional(),
});

export const POST = userRoute(async ({ userId, request }) => {
  const input = await body(request, Input);
  await moveItem(userId, input.item, input);
});
