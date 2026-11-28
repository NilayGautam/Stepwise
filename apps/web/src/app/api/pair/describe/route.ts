import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { describePairing } from "@/server/pairing";

const Input = z.object({ code: z.string().max(20) });

/** The owner's phone: which computer is waiting with this code. */
export const POST = userRoute(async ({ userId, request }) =>
  describePairing(userId, (await body(request, Input)).code),
);
