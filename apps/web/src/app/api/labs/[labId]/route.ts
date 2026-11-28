import { z } from "zod";

import { forbidden } from "@/server/errors";
import { body, labRoute, userRoute } from "@/server/http";
import { labState, updateLab } from "@/server/labs";
import { trashItem } from "@/server/locker";

export const GET = labRoute<{ labId: string }>(async ({ userId, params }) =>
  labState(userId, params.labId),
);

const Patch = z.object({
  name: z.string().max(120).optional(),
  currentStepId: z.string().max(80).nullable().optional(),
  calculationsAllowed: z.boolean().optional(),
  due: z
    .object({
      at: z.iso.datetime({ offset: true }).nullable(),
      timeZone: z.string().max(64).optional(),
      remind: z.boolean().optional(),
    })
    .optional(),
});

export const PATCH = labRoute<{ labId: string }>(async ({ userId, guest, request, params }) => {
  const patch = await body(request, Patch);
  if (guest && (patch.name !== undefined || patch.due !== undefined)) {
    throw forbidden("Only the lab's owner can change this.");
  }
  await updateLab(userId, params.labId, patch);
});

export const DELETE = userRoute<{ labId: string }>(async ({ userId, params }) => {
  await trashItem(userId, { type: "lab", id: params.labId });
});
