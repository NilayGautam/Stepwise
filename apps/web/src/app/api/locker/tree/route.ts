import { userRoute } from "@/server/http";
import { folderTree } from "@/server/locker";

export const GET = userRoute(async ({ userId }) => ({ folders: await folderTree(userId) }));
