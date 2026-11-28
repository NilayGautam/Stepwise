import { labRoute } from "@/server/http";
import { reopenLab } from "@/server/labs";

export const POST = labRoute<{ labId: string }>(async ({ userId, params }) => {
  await reopenLab(userId, params.labId);
});
