import { userRoute } from "@/server/http";
import { listTrash } from "@/server/locker";

export const GET = userRoute(async ({ userId }) => ({ items: await listTrash(userId) }));
