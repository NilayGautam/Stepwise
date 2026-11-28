import "server-only";

import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { currentSession, UnauthorizedError } from "./auth";
import { db } from "./db/client";
import { lab } from "./db/schema";
import { currentRoomSession, ROOM_COOKIE } from "./rooms";

/**
 * Who is acting on a lab. The owner when signed in to the account that owns it; otherwise a
 * computer that joined the lab's room, acting on the owner's behalf for that one lab only.
 * ``userId`` is always the lab owner's id, so lab functions keep their ownership checks.
 */
export type LabActor = { userId: string; guest: boolean };

export async function labActor(labId: string): Promise<LabActor> {
  const session = await currentSession();
  if (session) {
    const owns = await db().query.lab.findFirst({
      columns: { id: true },
      where: and(eq(lab.id, labId), eq(lab.userId, session.user.id)),
    });
    if (owns) return { userId: session.user.id, guest: false };
  }
  const room = await currentRoomSession();
  if (room?.labId === labId) return { userId: room.ownerId, guest: true };
  // Signed in to another account: the lab functions answer "not found" as usual.
  if (session) return { userId: session.user.id, guest: false };
  throw new UnauthorizedError();
}

/** For lab pages: like labActor, but sends a visitor with no access to sign in. */
export async function pageActor(
  labId: string,
): Promise<
  | { userId: string; guest: true }
  | { userId: string; guest: false; user: { name: string; email: string } }
> {
  const session = await currentSession();
  const actor = await labActor(labId).catch(async (error: unknown) => {
    if (error instanceof UnauthorizedError) {
      // A computer whose room visit ended goes back to the code page, not to sign-in.
      redirect((await cookies()).has(ROOM_COOKIE) ? "/join?expired=1" : "/sign-in");
    }
    throw error;
  });
  if (actor.guest || !session) return { userId: actor.userId, guest: true };
  return {
    userId: actor.userId,
    guest: false,
    user: { name: session.user.name, email: session.user.email },
  };
}
