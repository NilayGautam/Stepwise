import { z } from "zod";

import { deleteKey, keyInfo, saveKey } from "@/server/apikeys";
import { body, userRoute } from "@/server/http";

export const GET = userRoute(async ({ userId }) => ({ key: await keyInfo(userId) }));

const Input = z.object({
  provider: z.enum(["anthropic", "openai", "google"]),
  apiKey: z.string().min(1).max(400),
});

export const PUT = userRoute(async ({ userId, request }) => {
  const { provider, apiKey } = await body(request, Input);
  await saveKey(userId, provider, apiKey);
  return { key: await keyInfo(userId) };
});

export const DELETE = userRoute(async ({ userId }) => {
  await deleteKey(userId);
});
