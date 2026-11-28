import { userRoute } from "@/server/http";
import { listFolder } from "@/server/locker";

export const GET = userRoute(async ({ userId, request }) => {
  const folderId = new URL(request.url).searchParams.get("folder");
  return listFolder(userId, folderId ?? null);
});
