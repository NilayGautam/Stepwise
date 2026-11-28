import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { approvePairing } from "@/server/pairing";

const Input = z.object({ code: z.string().max(20), labId: z.string().max(80) });

/** The owner's phone: let the waiting computer open this lab. */
export const POST = userRoute(async ({ userId, request }) => {
  const { code, labId } = await body(request, Input);
  await approvePairing(userId, code, labId);
});
