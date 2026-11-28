import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { renameFolder, trashItem } from "@/server/locker";

const Patch = z.object({ name: z.string().max(80) });

export const PATCH = userRoute<{ folderId: string }>(async ({ userId, request, params }) => {
  const { name } = await body(request, Patch);
  await renameFolder(userId, params.folderId, name);
});

export const DELETE = userRoute<{ folderId: string }>(async ({ userId, params }) => {
  await trashItem(userId, { type: "folder", id: params.folderId });
});
