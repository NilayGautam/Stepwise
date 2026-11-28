import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { restoreItem } from "@/server/locker";

const Input = z.object({ type: z.enum(["lab", "folder"]), id: z.string() });

export const POST = userRoute(async ({ userId, request }) => {
  await restoreItem(userId, await body(request, Input));
});
