import { z } from "zod";

import { camRoute } from "@/server/cam-route";
import { body } from "@/server/http";
import { camSaveImage } from "@/server/phone";

const Input = z.object({ value: z.unknown() });

/** Put an uploaded photo into one of the lab's image inputs. */
export const PUT = camRoute<{ token: string; fieldId: string }>(
  async ({ request, params, meta }) => {
    const { value } = await body(request, Input);
    await camSaveImage(params.token, params.fieldId, value, meta);
  },
);
