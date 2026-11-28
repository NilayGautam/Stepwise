import "server-only";

import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { cookies } from "next/headers";

import { normalizeRoomCode, ROOM_CODE_ALPHABET } from "@/lib/room-code";

import { newId, sha256Hex, toBase64 } from "./crypto";
import { db } from "./db/client";
import { devicePairing } from "./db/schema";
import { env } from "./env";
import { AppError, notFound } from "./errors";
import { limit } from "./guards";
import { ownedLab } from "./labs";
import { startRoomSession } from "./rooms";

/**
 * Phone approval: a shared computer shows a short code, and the lab's owner enters it on their
 * signed-in phone and picks the lab to open (spec/Tech.md, Room codes). Nothing reusable is
 * ever typed on the shared computer.
 */
export const PAIRING_MINUTES = 10;
export const PAIRING_CODE_LENGTH = 6;
/** One cookie per pairing, so two requests from one browser can't swap codes. */
const pairCookie = (id: string) => `stepwise_pair_${id}`;

function randomCode(): string {
  const n = ROOM_CODE_ALPHABET.length;
  let code = "";
  while (code.length < PAIRING_CODE_LENGTH) {
    const [b = 0] = crypto.getRandomValues(new Uint8Array(1));
    if (b < 256 - (256 % n)) code += ROOM_CODE_ALPHABET.charAt(b % n);
  }
  return code;
}

const hashToken = (token: string) => sha256Hex(new TextEncoder().encode(token));

/** The shared computer asks to be approved; returns the code to enter on the phone. */
export async function startPairing(meta: { ip: string | null; userAgent: string | null }) {
  if (meta.ip || process.env.NODE_ENV === "production") {
    await limit(`pair-start:${meta.ip ?? "unknown"}`, 10, 10 * 60);
  }
  const database = db();
  await database.delete(devicePairing).where(lt(devicePairing.expiresAt, new Date()));
  const token = toBase64(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = new Date(Date.now() + PAIRING_MINUTES * 60_000);
  const id = newId("pair");
  for (let attempt = 0; ; attempt++) {
    const code = randomCode();
    try {
      await database.insert(devicePairing).values({
        id,
        code,
        tokenHash: await hashToken(token),
        userAgent: meta.userAgent?.slice(0, 300) ?? null,
        expiresAt,
      });
      (await cookies()).set(pairCookie(id), token, {
        httpOnly: true,
        secure: env().APP_URL.startsWith("https://"),
        sameSite: "lax",
        path: "/",
        maxAge: PAIRING_MINUTES * 60,
      });
      return { id, code, expiresAt: expiresAt.toISOString() };
    } catch (error) {
      if (attempt >= 3 || !String(error).includes("device_pairing_code_idx")) throw error;
    }
  }
}

/**
 * The shared computer checks whether it has been approved. On approval it gets access to the
 * chosen lab (a session like a room-code visit) and the pairing is used up.
 */
export async function pairingStatus(
  id: string,
): Promise<
  | { status: "pending"; code: string }
  | { status: "expired" }
  | { status: "approved"; labId: string }
> {
  const jar = await cookies();
  const token = jar.get(pairCookie(id))?.value;
  if (!token) return { status: "expired" };
  const database = db();
  const row = await database.query.devicePairing.findFirst({
    where: and(eq(devicePairing.id, id), eq(devicePairing.tokenHash, await hashToken(token))),
  });
  if (!row || row.expiresAt < new Date()) {
    jar.delete(pairCookie(id));
    return { status: "expired" };
  }
  if (!row.approvedLabId) return { status: "pending", code: row.code };
  const used = await database
    .delete(devicePairing)
    .where(eq(devicePairing.id, row.id))
    .returning({ id: devicePairing.id });
  if (!used.length) return { status: "expired" };
  await startRoomSession(row.approvedLabId, "phone", row.userAgent);
  jar.delete(pairCookie(id));
  return { status: "approved", labId: row.approvedLabId };
}

async function pendingByCode(userId: string, code: string) {
  await limit(`pair-check:${userId}`, 30, 10 * 60);
  const normalized = normalizeRoomCode(code);
  const row =
    normalized.length === PAIRING_CODE_LENGTH
      ? await db().query.devicePairing.findFirst({
          where: and(
            eq(devicePairing.code, normalized),
            gt(devicePairing.expiresAt, new Date()),
            isNull(devicePairing.approvedLabId),
          ),
        })
      : undefined;
  if (!row) {
    throw new AppError(
      404,
      "pairing_not_found",
      "No computer is waiting with that code. Check it, or start again on the computer.",
    );
  }
  return row;
}

/** On the owner's phone: which computer is asking, so they can recognize it. */
export async function describePairing(userId: string, code: string) {
  const row = await pendingByCode(userId, code);
  return { userAgent: row.userAgent, createdAt: row.createdAt.toISOString() };
}

/** On the owner's phone: let the waiting computer open one of their labs. */
export async function approvePairing(userId: string, code: string, labId: string) {
  const row = await pendingByCode(userId, code);
  const target = await ownedLab(userId, labId);
  if (target.deletedAt) throw notFound("That lab");
  const approved = await db()
    .update(devicePairing)
    .set({ approvedLabId: labId })
    .where(and(eq(devicePairing.id, row.id), isNull(devicePairing.approvedLabId)))
    .returning({ id: devicePairing.id });
  if (!approved.length) throw notFound("That request");
}
