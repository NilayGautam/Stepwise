import "server-only";

import type { ImageValue } from "@stepwise/schema";
import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import { cookies } from "next/headers";

import { flattenSteps } from "@/lib/lab-types";
import { linkEnd, PHONE_UPLOADS_PER_HOUR, shouldTouch } from "@/lib/phone-link";
import { applySpotDecisions } from "@/lib/spots";

import { currentSession } from "./auth";
import { newId, safeEqual, sha256Hex } from "./crypto";
import { viewUrl } from "./azure";
import { db } from "./db/client";
import { lab, labRoom, labValue, phoneLink, phoneUpload, roomSession, session } from "./db/schema";
import { env } from "./env";
import { AppError, badRequest, forbidden, notFound } from "./errors";
import { limit } from "./guards";
import { imageUploadTarget, labSpots, saveValue } from "./labs";
import { currentRoomSession } from "./rooms";
import { templateView } from "./templates";

/**
 * Phone camera for a session (spec/Tech.md; ADR 0009). A computer working on a lab shows a QR
 * code for `/cam/<token>`; the first phone to open it claims it with a cookie and can then only
 * send images into that lab's image inputs. The link ends with the computer's session, on
 * Disconnect, when another phone takes over, or after two hours without activity.
 */
export const CAM_COOKIE = "stepwise_cam";

const hash = (token: string) => sha256Hex(new TextEncoder().encode(token));

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Buffer.from(bytes).toString("base64url");
}

// ---------------------------------------------------------------------------
// The computer's side
// ---------------------------------------------------------------------------

/**
 * Which computer session is acting on this lab: the owner's signed-in session, or the room
 * session of a computer that joined by room code or phone approval.
 */
export async function currentComputer(labId: string, guest: boolean): Promise<string> {
  if (!guest) {
    const s = await currentSession();
    if (s) return `auth:${s.session.id}`;
  }
  const room = await currentRoomSession();
  if (room?.labId === labId) return `room:${room.sessionId}`;
  throw forbidden("Open the lab on this computer first.");
}

/** Whether the computer session that made a link is still open. */
async function computerAlive(computer: string, labId: string, now: Date): Promise<boolean> {
  const database = db();
  const [kind, id] = [
    computer.slice(0, computer.indexOf(":")),
    computer.slice(computer.indexOf(":") + 1),
  ];
  if (kind === "auth") {
    const row = await database.query.session.findFirst({
      columns: { id: true },
      where: and(eq(session.id, id), gt(session.expiresAt, now)),
    });
    return Boolean(row);
  }
  if (kind === "room") {
    const [row] = await database
      .select({ via: roomSession.via, roomExpires: labRoom.expiresAt })
      .from(roomSession)
      .leftJoin(labRoom, eq(labRoom.labId, roomSession.labId))
      .where(
        and(eq(roomSession.id, id), eq(roomSession.labId, labId), gt(roomSession.expiresAt, now)),
      );
    if (!row) return false;
    return row.via !== "code" || (row.roomExpires !== null && row.roomExpires > now);
  }
  return false;
}

type LinkRow = typeof phoneLink.$inferSelect;

/** The link's state now, ending it in the database if it just ran out. */
async function liveLink(link: LinkRow, now = new Date()): Promise<LinkRow | null> {
  if (link.endedAt) return null;
  const owner = await db().query.lab.findFirst({
    columns: { deletedAt: true },
    where: eq(lab.id, link.labId),
  });
  const reason = linkEnd(link, now, {
    computerAlive: await computerAlive(link.computer, link.labId, now),
    labTrashed: owner?.deletedAt !== null,
  });
  if (reason === null) return link;
  await db().update(phoneLink).set({ endedAt: now }).where(eq(phoneLink.id, link.id));
  return null;
}

async function activeLink(labId: string, computer: string): Promise<LinkRow | null> {
  const row = await db().query.phoneLink.findFirst({
    where: and(
      eq(phoneLink.labId, labId),
      eq(phoneLink.computer, computer),
      isNull(phoneLink.endedAt),
    ),
    orderBy: desc(phoneLink.createdAt),
  });
  return row ? liveLink(row) : null;
}

/** A new QR link for this computer. Any earlier link from this computer ends. */
export async function createPhoneLink(
  userId: string,
  labId: string,
  guest: boolean,
): Promise<{ token: string; path: string }> {
  const owned = await db().query.lab.findFirst({
    columns: { id: true, deletedAt: true },
    where: and(eq(lab.id, labId), eq(lab.userId, userId)),
  });
  if (!owned || owned.deletedAt) throw notFound("That lab");
  await limit(`phone-link:${labId}`, 30, 3600);
  const computer = await currentComputer(labId, guest);
  const database = db();
  const now = new Date();
  const token = randomToken();
  const id = newId("ph");
  await database.insert(phoneLink).values({
    id,
    labId,
    computer,
    tokenHash: await hash(token),
    lastActiveAt: now,
  });
  // Two requests at once must still leave one link per computer: the newest wins.
  await database
    .update(phoneLink)
    .set({ endedAt: now })
    .where(
      and(
        eq(phoneLink.labId, labId),
        eq(phoneLink.computer, computer),
        isNull(phoneLink.endedAt),
        ne(phoneLink.id, id),
      ),
    );
  return { token, path: `/cam/${token}` };
}

export type PhoneUploadInfo = {
  id: string;
  fieldId: string;
  createdAt: string;
  /** The image as it is saved in the lab now, or null if it was replaced since. */
  value: ImageValue | null;
  url: string | null;
};

export type PhoneStatus =
  | { state: "none" }
  | { state: "waiting"; since: string }
  | { state: "connected"; phone: string; since: string; uploads: PhoneUploadInfo[] };

/** What the computer shows: whether a phone is connected, and the images it sent. */
export async function phoneStatus(labId: string, guest: boolean): Promise<PhoneStatus> {
  const computer = await currentComputer(labId, guest);
  const link = await activeLink(labId, computer);
  if (!link) return { state: "none" };
  if (!link.phoneHash || !link.claimedAt) {
    return { state: "waiting", since: link.createdAt.toISOString() };
  }
  const database = db();
  const rows = await database
    .select()
    .from(phoneUpload)
    .where(eq(phoneUpload.linkId, link.id))
    .orderBy(desc(phoneUpload.createdAt))
    .limit(20);
  const values = await database
    .select({ fieldId: labValue.fieldId, value: labValue.value })
    .from(labValue)
    .where(eq(labValue.labId, labId));
  const byField = new Map(values.map((v) => [v.fieldId, v.value as ImageValue | null]));
  const uploads: PhoneUploadInfo[] = [];
  for (const r of rows) {
    const current = byField.get(r.fieldId);
    const live = current && typeof current === "object" && current.blob === r.blob ? current : null;
    uploads.push({
      id: r.id,
      fieldId: r.fieldId,
      createdAt: r.createdAt.toISOString(),
      value: live,
      url: live ? await viewUrl(r.blob) : null,
    });
  }
  return {
    state: "connected",
    phone: phoneName(link.phoneAgent),
    since: link.claimedAt.toISOString(),
    uploads,
  };
}

export async function disconnectPhone(labId: string, guest: boolean): Promise<void> {
  const computer = await currentComputer(labId, guest);
  await db()
    .update(phoneLink)
    .set({ endedAt: new Date() })
    .where(
      and(eq(phoneLink.labId, labId), eq(phoneLink.computer, computer), isNull(phoneLink.endedAt)),
    );
}

/** A short, human name for a phone from its user agent. */
export function phoneName(userAgent: string | null): string {
  const ua = userAgent ?? "";
  if (ua.includes("iPhone")) return "iPhone";
  if (ua.includes("iPad")) return "iPad";
  if (ua.includes("Android")) return "Android phone";
  return "Phone";
}

// ---------------------------------------------------------------------------
// The phone's side
// ---------------------------------------------------------------------------

type Meta = { ip: string | null; userAgent: string | null };

async function ipLimit(name: string, meta: Meta, max: number, seconds: number) {
  if (meta.ip || process.env.NODE_ENV === "production") {
    await limit(`${name}:${meta.ip ?? "unknown"}`, max, seconds);
  }
}

async function linkByToken(token: string): Promise<LinkRow | null> {
  if (token.length < 40 || token.length > 64) return null;
  const row = await db().query.phoneLink.findFirst({
    where: eq(phoneLink.tokenHash, await hash(token)),
  });
  return row ?? null;
}

/** The cookie this phone holds for a link: `<link id>.<token>`. */
async function phoneCookie(): Promise<{ linkId: string; token: string } | null> {
  const raw = (await cookies()).get(CAM_COOKIE)?.value;
  const dot = raw?.indexOf(".") ?? -1;
  if (!raw || dot <= 0) return null;
  return { linkId: raw.slice(0, dot), token: raw.slice(dot + 1) };
}

const ENDED = { status: "ended" } as const;

/**
 * Opening the QR link. The first phone claims it; a phone that scans it later takes it over and
 * the earlier phone is ended. A phone that was taken over (it still holds a cookie for this link)
 * is not let back in by reloading: only a new QR code connects it again.
 */
export async function claimPhoneLink(
  token: string,
  meta: Meta,
): Promise<{ status: "ok" | "ended" }> {
  await ipLimit("cam-claim", meta, 30, 10 * 60);
  const link = await linkByToken(token);
  const live = link ? await liveLink(link) : null;
  if (!live) return ENDED;
  const held = await phoneCookie();
  if (held?.linkId === live.id) {
    if (live.phoneHash && safeEqual(await hash(held.token), live.phoneHash))
      return { status: "ok" };
    return ENDED;
  }
  const phoneToken = randomToken();
  const now = new Date();
  await db()
    .update(phoneLink)
    .set({
      phoneHash: await hash(phoneToken),
      phoneAgent: meta.userAgent?.slice(0, 300) ?? null,
      claimedAt: now,
      lastActiveAt: now,
    })
    .where(eq(phoneLink.id, live.id));
  // A browser-session cookie scoped to the camera pages: nothing stays on the phone afterwards.
  (await cookies()).set(CAM_COOKIE, `${live.id}.${phoneToken}`, {
    httpOnly: true,
    secure: env().APP_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/",
  });
  return { status: "ok" };
}

/** The link this phone holds, or null if it ended or belongs to another phone now. */
async function phoneLinkFor(token: string): Promise<LinkRow | null> {
  const link = await linkByToken(token);
  if (!link) return null;
  const held = await phoneCookie();
  if (held?.linkId !== link.id || !link.phoneHash) return null;
  if (!safeEqual(await hash(held.token), link.phoneHash)) return null;
  return liveLink(link);
}

async function touch(link: LinkRow, now = new Date()) {
  if (!shouldTouch(link.lastActiveAt, now)) return;
  await db().update(phoneLink).set({ lastActiveAt: now }).where(eq(phoneLink.id, link.id));
}

export type CamInput = {
  fieldId: string;
  label: string;
  /** The latest image this phone sent for this input, if it is still the one in the lab. */
  sent: { url: string; createdAt: string; strokesUrl: string | null } | null;
  /** The printed area under a drawing (PDF), for the drawing pad. */
  backdrop: { url: string; width: number; height: number } | null;
};

export type CamState =
  | { status: "ended" }
  | {
      status: "ok";
      labName: string;
      finished: boolean;
      stepId: string | null;
      inputs: CamInput[];
    };

/** What the phone shows: the lab's name and the image inputs on the computer's current step. */
export async function camState(
  token: string,
  meta: Meta & { visible: boolean },
): Promise<CamState> {
  await ipLimit("cam-state", meta, 600, 10 * 60);
  const link = await phoneLinkFor(token);
  if (!link) return ENDED;
  if (meta.visible) await touch(link);
  const database = db();
  const row = await database.query.lab.findFirst({ where: eq(lab.id, link.labId) });
  if (!row) return ENDED;
  const base = { status: "ok" as const, labName: row.name, finished: row.finishedAt !== null };
  const view = row.templateId ? await templateView(row.templateId) : null;
  if (!view) return { ...base, stepId: null, inputs: [] };
  const { sections } = applySpotDecisions(view.sections, await labSpots(row.id));
  const step = flattenSteps(sections).find((s) => s.step.id === row.currentStepId);
  const fields = step?.fields.filter((f) => f.type === "image") ?? [];
  if (!step || fields.length === 0) return { ...base, stepId: step?.step.id ?? null, inputs: [] };

  const [sentRows, values] = await Promise.all([
    database
      .select()
      .from(phoneUpload)
      .where(eq(phoneUpload.linkId, link.id))
      .orderBy(desc(phoneUpload.createdAt)),
    database
      .select({ fieldId: labValue.fieldId, value: labValue.value })
      .from(labValue)
      .where(eq(labValue.labId, row.id)),
  ]);
  const current = new Map(
    values.map((v) => [v.fieldId, v.value as { blob?: string; strokes?: string | null } | null]),
  );
  const inputs: CamInput[] = [];
  for (const f of fields) {
    const last = sentRows.find((u) => u.fieldId === f.id);
    const value = current.get(f.id);
    const stillThere = last && value?.blob === last.blob;
    inputs.push({
      fieldId: f.id,
      label: f.label,
      // Only this phone's own picture, and its strokes when it was drawn, so it can be edited.
      sent:
        last && stillThere
          ? {
              url: await viewUrl(last.blob),
              createdAt: last.createdAt.toISOString(),
              strokesUrl: value.strokes ? await viewUrl(value.strokes) : null,
            }
          : null,
      backdrop: f.backdrop
        ? {
            url: await viewUrl(f.backdrop.blob),
            width: f.backdrop.width,
            height: f.backdrop.height,
          }
        : null,
    });
  }
  return { ...base, stepId: step.step.id, inputs };
}

const gone = () =>
  new AppError(410, "phone_ended", "This phone is no longer connected. Scan a new QR code.");

async function ownerOf(labId: string): Promise<string> {
  const row = await db().query.lab.findFirst({
    columns: { userId: true },
    where: eq(lab.id, labId),
  });
  if (!row) throw gone();
  return row.userId;
}

/** An upload URL for an image (or a drawing's strokes) from the phone. */
export async function camUploadTarget(token: string, contentType: string, meta: Meta) {
  await ipLimit("cam-upload", meta, 120, 3600);
  const link = await phoneLinkFor(token);
  if (!link) throw gone();
  if (contentType !== "application/json") {
    await limit(`cam-upload:${link.id}`, PHONE_UPLOADS_PER_HOUR, 3600);
  }
  await touch(link);
  return imageUploadTarget(await ownerOf(link.labId), link.labId, contentType);
}

/** Put an image the phone uploaded into one of the lab's image inputs. */
export async function camSaveImage(token: string, fieldId: string, value: unknown, meta: Meta) {
  await ipLimit("cam-save", meta, 120, 3600);
  const link = await phoneLinkFor(token);
  if (!link) throw gone();
  const image = value as { blob?: unknown } | null;
  if (!image || typeof image !== "object" || typeof image.blob !== "string") {
    throw badRequest("Send an image.");
  }
  const row = await db().query.lab.findFirst({ where: eq(lab.id, link.labId) });
  if (!row?.templateId) throw gone();
  // Only image inputs, as this lab sees them after "What is this?" answers.
  const view = await templateView(row.templateId);
  const { sections } = applySpotDecisions(view?.sections ?? [], await labSpots(row.id));
  const field = sections.flatMap((s) => s.fields).find((f) => f.id === fieldId);
  if (field?.type !== "image") throw notFound("That picture input");
  await saveValue(row.userId, row.id, fieldId, { value });
  await db()
    .insert(phoneUpload)
    .values({ id: newId("pu"), linkId: link.id, labId: row.id, fieldId, blob: image.blob });
  await touch(link, new Date());
}
