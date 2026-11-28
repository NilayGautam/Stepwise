import "server-only";

import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";

import {
  normalizeAnswer,
  normalizeRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from "@/lib/room-code";

import { newId, sha256Hex, toBase64 } from "./crypto";
import { db } from "./db/client";
import { lab, labRoom, roomSession } from "./db/schema";
import { env } from "./env";
import { AppError, badRequest, notFound } from "./errors";
import { limit } from "./guards";
import { ownedLab } from "./labs";

/** How long a room code keeps working after it is created or changed. */
export const ROOM_LIFETIME_DAYS = 30;
/** How long one joined computer stays in the room. */
export const ROOM_SESSION_HOURS = 12;
/** Wrong answers before the room locks until its owner changes the question. */
export const MAX_FAILED_ANSWERS = 5;
export const ROOM_COOKIE = "stepwise_room";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

export type RoomInfo = {
  code: string;
  question: string;
  locked: boolean;
  expiresAt: string;
};

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  // 256 is not a multiple of the alphabet size; reject the biased tail.
  let code = "";
  for (const b of bytes) {
    if (b >= 256 - (256 % ROOM_CODE_ALPHABET.length)) return randomCode();
    code += ROOM_CODE_ALPHABET.charAt(b % ROOM_CODE_ALPHABET.length);
  }
  return code;
}

function randomToken(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

const tokenHash = (token: string) => sha256Hex(new TextEncoder().encode(token));

function validateSecret(question: string, answer: string) {
  const q = question.trim();
  if (q.length < 4) throw badRequest("Write a question only you know the answer to.");
  if (q.length > 140) throw badRequest("Keep the question under 140 characters.");
  const a = normalizeAnswer(answer);
  if (a.length < 3) throw badRequest("The answer needs at least 3 characters.");
  if (a.length > 80) throw badRequest("Keep the answer under 80 characters.");
  if (normalizeAnswer(q).includes(a)) throw badRequest("The answer can't be part of the question.");
  return { question: q, answer: a };
}

// ---------------------------------------------------------------------------
// Owner side
// ---------------------------------------------------------------------------

export async function roomInfo(userId: string, labId: string): Promise<RoomInfo | null> {
  await ownedLab(userId, labId);
  const database = db();
  const room = await database.query.labRoom.findFirst({ where: eq(labRoom.labId, labId) });
  if (!room || room.expiresAt < new Date()) return null;
  return {
    code: room.code,
    question: room.question,
    locked: room.lockedAt !== null,
    expiresAt: room.expiresAt.toISOString(),
  };
}

export type LabDevice = {
  id: string;
  via: "code" | "phone";
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
};

/** Every computer that currently has access to this lab, by room code or phone approval. */
export async function labDevices(userId: string, labId: string): Promise<LabDevice[]> {
  await ownedLab(userId, labId);
  const rows = await db()
    .select()
    .from(roomSession)
    .where(and(eq(roomSession.labId, labId), gt(roomSession.expiresAt, new Date())))
    .orderBy(roomSession.createdAt);
  return rows.map((d) => ({
    id: d.id,
    via: d.via,
    userAgent: d.userAgent,
    createdAt: d.createdAt.toISOString(),
    lastSeenAt: d.lastSeenAt.toISOString(),
  }));
}

/**
 * Create the lab's room, or replace its question and answer. A new code is issued when asked
 * (or when there is no room yet). Either way every computer that joined with the code is signed
 * out, since the old secret may be the reason for the change.
 */
export async function saveRoom(
  userId: string,
  labId: string,
  input: { question: string; answer: string; newCode?: boolean },
): Promise<RoomInfo> {
  const row = await ownedLab(userId, labId);
  if (row.deletedAt) throw notFound("That lab");
  const { question, answer } = validateSecret(input.question, input.answer);
  const database = db();
  const existing = await database.query.labRoom.findFirst({ where: eq(labRoom.labId, labId) });
  const keepCode = existing && existing.expiresAt > new Date() && !input.newCode;
  const values = {
    question,
    answerHash: await hashPassword(answer),
    failedAttempts: 0,
    lockedAt: null,
    expiresAt: new Date(Date.now() + ROOM_LIFETIME_DAYS * DAY),
  };
  for (let attempt = 0; ; attempt++) {
    const code = keepCode ? existing.code : randomCode();
    try {
      await database.transaction(async (tx) => {
        await tx
          .delete(roomSession)
          .where(and(eq(roomSession.labId, labId), eq(roomSession.via, "code")));
        await tx
          .insert(labRoom)
          .values({ labId, userId, code, ...values })
          .onConflictDoUpdate({ target: labRoom.labId, set: { code, ...values } });
      });
      break;
    } catch (error) {
      // A code collision is astronomically rare; try a fresh one a few times.
      if (keepCode || attempt >= 3 || !String(error).includes("lab_room_code_idx")) throw error;
    }
  }
  const info = await roomInfo(userId, labId);
  if (!info) throw new AppError(500, "internal", "The room could not be saved.");
  return info;
}

/** Close the room: its code stops working and every computer using this lab is signed out. */
export async function closeRoom(userId: string, labId: string): Promise<void> {
  await ownedLab(userId, labId);
  await db().transaction(async (tx) => {
    await tx.delete(labRoom).where(eq(labRoom.labId, labId));
    await tx.delete(roomSession).where(eq(roomSession.labId, labId));
  });
}

export async function signOutDevice(userId: string, labId: string, deviceId: string) {
  await ownedLab(userId, labId);
  await db()
    .delete(roomSession)
    .where(and(eq(roomSession.labId, labId), eq(roomSession.id, deviceId)));
}

/** Every open room the user has, for Settings. */
export async function roomsForUser(userId: string) {
  const rows = await db()
    .select({
      labId: labRoom.labId,
      labName: lab.name,
      code: labRoom.code,
      locked: labRoom.lockedAt,
      expiresAt: labRoom.expiresAt,
      devices: sql<number>`(select count(*)::int from ${roomSession} where ${roomSession.labId} = ${labRoom.labId} and ${roomSession.expiresAt} > now())`,
    })
    .from(labRoom)
    .innerJoin(lab, eq(lab.id, labRoom.labId))
    .where(
      and(eq(labRoom.userId, userId), gt(labRoom.expiresAt, new Date()), isNull(lab.deletedAt)),
    )
    .orderBy(lab.name);
  return rows.map((r) => ({
    labId: r.labId,
    labName: r.labName,
    code: r.code,
    locked: r.locked !== null,
    expiresAt: r.expiresAt.toISOString(),
    devices: r.devices,
  }));
}

// ---------------------------------------------------------------------------
// Joining
// ---------------------------------------------------------------------------

const wrongCode = () =>
  new AppError(404, "room_not_found", "No open lab has that code. Check it and try again.");

async function openRoom(code: string) {
  const normalized = normalizeRoomCode(code);
  if (normalized.length !== ROOM_CODE_LENGTH) throw wrongCode();
  const room = await db()
    .select({ room: labRoom, deletedAt: lab.deletedAt })
    .from(labRoom)
    .innerJoin(lab, eq(lab.id, labRoom.labId))
    .where(eq(labRoom.code, normalized))
    .then((rows) => rows[0]);
  if (!room || room.deletedAt || room.room.expiresAt < new Date()) throw wrongCode();
  return room.room;
}

const lockedError = () =>
  new AppError(
    423,
    "room_locked",
    "This lab is locked after too many wrong answers. Its owner can unlock it by changing the question.",
  );

/** Step one of joining: the code shows the owner's question. */
/**
 * Guessing codes or answers is limited per IP. Cloudflare always sends the client IP in
 * production; only local development has none, where the limit would just block the test suite.
 */
async function limitGuesses(ip: string | null) {
  if (!ip && process.env.NODE_ENV !== "production") return;
  await limit(`room-join:${ip ?? "unknown"}`, 30, 15 * 60);
}

export async function roomQuestion(code: string, ip: string | null) {
  await limitGuesses(ip);
  const room = await openRoom(code);
  if (room.lockedAt) throw lockedError();
  return { question: room.question };
}

/** Step two: the right answer starts a room session on this computer and sets its cookie. */
export async function joinRoom(
  code: string,
  answer: string,
  meta: { ip: string | null; userAgent: string | null },
): Promise<{ labId: string }> {
  const room = await openRoom(code).catch(async (error: unknown) => {
    await limitGuesses(meta.ip);
    throw error;
  });
  if (room.lockedAt) throw lockedError();
  const ok = await verifyPassword({ hash: room.answerHash, password: normalizeAnswer(answer) });
  const database = db();
  if (!ok) {
    await limitGuesses(meta.ip);
    const [updated] = await database
      .update(labRoom)
      .set({
        failedAttempts: sql`${labRoom.failedAttempts} + 1`,
        lockedAt: sql`case when ${labRoom.failedAttempts} + 1 >= ${MAX_FAILED_ANSWERS} then now() else null end`,
      })
      .where(eq(labRoom.labId, room.labId))
      .returning({ failedAttempts: labRoom.failedAttempts });
    const left = MAX_FAILED_ANSWERS - (updated?.failedAttempts ?? MAX_FAILED_ANSWERS);
    if (left <= 0) throw lockedError();
    throw new AppError(
      403,
      "wrong_answer",
      `That answer isn't right. ${left} ${left === 1 ? "try" : "tries"} left before the lab locks.`,
    );
  }
  await database.update(labRoom).set({ failedAttempts: 0 }).where(eq(labRoom.labId, room.labId));
  await startRoomSession(room.labId, "code", meta.userAgent);
  return { labId: room.labId };
}

/** Give this computer access to one lab and set its cookie. */
export async function startRoomSession(
  labId: string,
  via: "code" | "phone",
  userAgent: string | null,
): Promise<void> {
  const token = randomToken();
  await db()
    .insert(roomSession)
    .values({
      id: newId("rs"),
      labId,
      via,
      tokenHash: await tokenHash(token),
      userAgent: userAgent?.slice(0, 300) ?? null,
      expiresAt: new Date(Date.now() + ROOM_SESSION_HOURS * HOUR),
    });
  // A browser-session cookie: closing the browser on a shared computer ends the visit, and the
  // server-side expiry ends it after ROOM_SESSION_HOURS regardless.
  (await cookies()).set(ROOM_COOKIE, `${labId}.${token}`, {
    httpOnly: true,
    secure: env().APP_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/",
  });
}

/**
 * The lab this computer joined through a room, if any. Returns the lab and its owner so lab
 * functions can run on the owner's behalf for that one lab.
 */
export async function currentRoomSession(): Promise<{
  sessionId: string;
  labId: string;
  ownerId: string;
} | null> {
  const raw = (await cookies()).get(ROOM_COOKIE)?.value;
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const labId = raw.slice(0, dot);
  const hash = await tokenHash(raw.slice(dot + 1));
  const database = db();
  const [row] = await database
    .select({ session: roomSession, ownerId: lab.userId, roomExpires: labRoom.expiresAt })
    .from(roomSession)
    .innerJoin(lab, eq(lab.id, roomSession.labId))
    .leftJoin(labRoom, eq(labRoom.labId, roomSession.labId))
    .where(and(eq(roomSession.tokenHash, hash), eq(roomSession.labId, labId)));
  const now = new Date();
  if (!row || row.session.expiresAt < now) return null;
  // A computer that joined with the code loses access when the room closes or expires; one
  // approved from the owner's phone doesn't depend on a room.
  if (row.session.via === "code" && (row.roomExpires === null || row.roomExpires < now)) {
    return null;
  }
  if (now.getTime() - row.session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    await database
      .update(roomSession)
      .set({ lastSeenAt: now })
      .where(eq(roomSession.id, row.session.id));
  }
  return { sessionId: row.session.id, labId, ownerId: row.ownerId };
}

/** "Done on this computer": end this computer's visit. */
export async function leaveRoom(): Promise<void> {
  const current = await currentRoomSession();
  if (current) await db().delete(roomSession).where(eq(roomSession.id, current.sessionId));
  (await cookies()).delete(ROOM_COOKIE);
}
