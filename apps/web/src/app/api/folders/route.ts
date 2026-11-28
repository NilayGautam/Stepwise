import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { createFolder } from "@/server/locker";

const Input = z.object({ parentId: z.string().nullable(), name: z.string().max(80) });

export const POST = userRoute(async ({ userId, request }) => {
  const { parentId, name } = await body(request, Input);
  return { id: await createFolder(userId, parentId, name) };
});
