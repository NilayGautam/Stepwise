import { userRoute } from "@/server/http";
import { signOutDevice } from "@/server/rooms";

export const DELETE = userRoute<{ labId: string; deviceId: string }>(async ({ userId, params }) => {
  await signOutDevice(userId, params.labId, params.deviceId);
});
