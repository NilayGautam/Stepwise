import { z } from "zod";

import { body, userRoute } from "@/server/http";
import { closeRoom, labDevices, roomInfo, saveRoom } from "@/server/rooms";

/**
 * The lab's room code and the computers using the lab, for its owner only (a joined computer
 * can't see or change them).
 */
export const GET = userRoute<{ labId: string }>(async ({ userId, params }) => ({
  room: await roomInfo(userId, params.labId),
  devices: await labDevices(userId, params.labId),
}));

const Input = z.object({
  question: z.string().max(400),
  answer: z.string().max(400),
  newCode: z.boolean().optional(),
});

export const PUT = userRoute<{ labId: string }>(async ({ userId, request, params }) => ({
  room: await saveRoom(userId, params.labId, await body(request, Input)),
  devices: await labDevices(userId, params.labId),
}));

export const DELETE = userRoute<{ labId: string }>(async ({ userId, params }) => {
  await closeRoom(userId, params.labId);
});
