import { userRoute } from "@/server/http";
import { roomsForUser } from "@/server/rooms";

export const GET = userRoute(async ({ userId }) => ({ rooms: await roomsForUser(userId) }));
