import { userRoute } from "@/server/http";
import { search } from "@/server/locker";

export const GET = userRoute(async ({ userId, request }) => {
  return search(userId, new URL(request.url).searchParams.get("q") ?? "");
});
