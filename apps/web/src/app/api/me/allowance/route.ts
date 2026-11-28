import { userRoute } from "@/server/http";
import { allowance } from "@/server/quota";

export const GET = userRoute(async ({ userId }) => allowance(userId));
