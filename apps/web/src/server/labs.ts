import "server-only";

import type {
  ByokCredentials,
  FieldValue as EngineFieldValue,
  HostedCredentials,
  IngestJob,
  Provider,
  Section,
} from "@stepwise/schema";
import { and, desc, eq, isNull, max, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";

import { labStatus, type LabStatus } from "@/lib/status";
import { applySpotDecisions, decisionAllowed, type SpotDecision } from "@/lib/spots";
import { hasValue, validateValue, type FieldValue } from "@/lib/values";

import {
  blobProperties,
  deleteBlob,
  downloadUrl,
  enqueue,
  readBlob,
  uploadUrl,
  viewUrl,
} from "./azure";
import { newId, sha256Hex } from "./crypto";
import { db } from "./db/client";
import {
  apiKey,
  document,
  folder,
  lab,
  labStep,
  labValue,
  processingRun,
  render,
  spotDecision,
  template,
} from "./db/schema";
import { UnauthorizedError } from "./auth";
import { renderLab } from "./engine/client";
import { badRequest, conflict, forbidden, notFound, AppError } from "./errors";
import { limit } from "./guards";
import { allowance, type Allowance } from "./quota";
import { labPrefix, userPrefix } from "./purge";
import { fieldsById, templateView, type TemplateView } from "./templates";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_ATTEMPTS = 5;
const CONTENT_TYPES = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
} as const;

// ---------------------------------------------------------------------------
// Ownership helpers
// ---------------------------------------------------------------------------

export async function ownedLab(userId: string, labId: string) {
  const row = await db().query.lab.findFirst({
    where: and(eq(lab.id, labId), eq(lab.userId, userId)),
  });
  if (!row) throw notFound("That lab");
  return row;
}

async function ownedFolderOrRoot(userId: string, folderId: string | null): Promise<string | null> {
  if (!folderId) return null;
  const row = await db().query.folder.findFirst({
    where: and(eq(folder.id, folderId), eq(folder.userId, userId), isNull(folder.deletedAt)),
  });
  if (!row) throw notFound("That folder");
  return row.id;
}

/** A sort key that places a new item at the end of a folder. */
export async function nextSortKey(userId: string, folderId: string | null): Promise<string> {
  const database = db();
  const folderFilter = folderId ? eq(lab.folderId, folderId) : isNull(lab.folderId);
  const [lastLab] = await database
    .select({ key: max(lab.sortKey) })
    .from(lab)
    .where(and(eq(lab.userId, userId), folderFilter, isNull(lab.deletedAt)));
  const parentFilter = folderId ? eq(folder.parentId, folderId) : isNull(folder.parentId);
  const [lastFolder] = await database
    .select({ key: max(folder.sortKey) })
    .from(folder)
    .where(and(eq(folder.userId, userId), parentFilter, isNull(folder.deletedAt)));
  const keys = [lastLab?.key, lastFolder?.key].filter((k): k is string => !!k).sort();
  return generateKeyBetween(keys.at(-1) ?? null, null);
}

function formatOf(fileName: string): "docx" | "pdf" | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".docx")) return "docx";
  if (lower.endsWith(".pdf")) return "pdf";
  return null;
}

function safeFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? "manual";
  const cleaned = base
    .replace(/[^\w.\- ()]+/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(-120) || "manual";
}

function labNameFrom(fileName: string): string {
  return (
    fileName
      .replace(/\.(docx|pdf)$/i, "")
      .replace(/[_-]+/g, " ")
      .trim()
      .slice(0, 120) || "Untitled lab"
  );
}

// ---------------------------------------------------------------------------
// Upload and start
// ---------------------------------------------------------------------------

export async function createUpload(
  userId: string,
  input: { fileName: string; size: number },
): Promise<{ documentId: string; uploadUrl: string }> {
  await limit(`upload:${userId}`, 20, 3600);
  const format = formatOf(input.fileName);
  if (!format) throw badRequest("Upload a .docx or .pdf file.", "unsupported_type");
  if (input.size <= 0) throw badRequest("That file is empty.", "empty_file");
  if (input.size > MAX_UPLOAD_BYTES) throw badRequest("Files can be up to 25 MB.", "too_large");
  const documentId = newId("doc");
  const fileName = safeFileName(input.fileName);
  const blobPath = `${userPrefix(userId)}uploads/${documentId}/${fileName}`;
  await db().insert(document).values({
    id: documentId,
    userId,
    blobPath,
    fileName,
    format,
    sizeBytes: input.size,
  });
  return { documentId, uploadUrl: await uploadUrl(blobPath) };
}

function looksLike(format: "docx" | "pdf", bytes: Uint8Array): boolean {
  if (format === "pdf") {
    return String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
  }
  return bytes[0] === 0x50 && bytes[1] === 0x4b; // a zip container
}

export type StartOptions = {
  /** The manual was processed before (by anyone): it's free and instant. */
  reused: boolean;
  hosted: { remaining: number; limit: number; available: boolean };
  byok: { configured: boolean; provider: string | null; hint: string | null };
};

/** After the browser uploaded the file: verify it, hash it, create the lab. */
export async function completeUpload(
  userId: string,
  documentId: string,
  input: { folderId: string | null; name?: string },
): Promise<{ labId: string; options: StartOptions }> {
  const database = db();
  const doc = await database.query.document.findFirst({
    where: and(eq(document.id, documentId), eq(document.userId, userId)),
  });
  if (!doc) throw notFound("That upload");
  const props = await blobProperties(doc.blobPath);
  if (!props) throw badRequest("The upload didn't finish. Try again.", "upload_missing");
  if (props.size > MAX_UPLOAD_BYTES) throw badRequest("Files can be up to 25 MB.", "too_large");
  const bytes = new Uint8Array(await readBlob(doc.blobPath));
  if (!looksLike(doc.format, bytes)) {
    throw badRequest(
      `That file isn't a valid ${doc.format.toUpperCase()}. Check that it opens, then try again.`,
      "invalid_file",
    );
  }
  const sha256 = await sha256Hex(bytes);
  await database
    .update(document)
    .set({ sha256, sizeBytes: bytes.byteLength })
    .where(eq(document.id, doc.id));

  // Uploading again a manual whose lab never got its steps (it failed, or was never started)
  // reopens that lab instead of adding a second copy of it to the Locker.
  const [stuck] = await database
    .select({ id: lab.id })
    .from(lab)
    .innerJoin(document, eq(document.id, lab.documentId))
    .leftJoin(template, eq(template.id, lab.templateId))
    .where(
      and(
        eq(lab.userId, userId),
        isNull(lab.deletedAt),
        eq(document.sha256, sha256),
        sql`(${lab.templateId} is null or ${template.status} = 'failed')`,
      ),
    )
    .orderBy(desc(lab.createdAt))
    .limit(1);
  const chosenName = input.name?.trim().slice(0, 120);
  if (stuck) {
    await deleteBlob(doc.blobPath);
    await database.delete(document).where(eq(document.id, doc.id));
    if (chosenName)
      await database.update(lab).set({ name: chosenName }).where(eq(lab.id, stuck.id));
    return { labId: stuck.id, options: startOptions(await allowance(userId), false) };
  }

  const folderId = await ownedFolderOrRoot(userId, input.folderId);
  const labId = newId("lab");
  const existing = await database.query.template.findFirst({ where: eq(template.sha256, sha256) });
  const reusable = existing && existing.status !== "failed";
  await database.insert(lab).values({
    id: labId,
    userId,
    folderId,
    name: chosenName || labNameFrom(doc.fileName),
    sortKey: await nextSortKey(userId, folderId),
    documentId: doc.id,
    templateId: reusable ? existing.id : null,
  });

  return { labId, options: startOptions(await allowance(userId), Boolean(reusable)) };
}

function startOptions(a: Allowance, reused: boolean): StartOptions {
  return {
    reused,
    hosted: { remaining: a.remaining, limit: a.limit, available: a.hostedAvailable },
    byok: {
      configured: a.key !== null,
      provider: a.key?.provider ?? null,
      hint: a.key?.hint ?? null,
    },
  };
}

async function credentialsFor(
  userId: string,
  mode: "hosted" | "byok",
): Promise<{ credentials: HostedCredentials | ByokCredentials; provider: string }> {
  if (mode === "hosted") return { credentials: { mode: "hosted" }, provider: "anthropic" };
  const key = await db().query.apiKey.findFirst({ where: eq(apiKey.userId, userId) });
  if (!key) throw badRequest("Add your API key in Settings first.", "no_key");
  return {
    credentials: { mode: "byok", provider: key.provider as Provider, key: key.encrypted },
    provider: key.provider,
  };
}

async function enqueueJob(
  templateId: string,
  doc: { blobPath: string; format: "docx" | "pdf"; sha256: string },
  credentials: HostedCredentials | ByokCredentials,
  attempt: number,
) {
  const job: IngestJob = {
    job_id: newId("job"),
    template_id: templateId,
    document_blob: doc.blobPath,
    format: doc.format,
    sha256: doc.sha256,
    credentials,
    attempt,
  };
  await enqueue(job);
}

/** Start processing a lab's manual: on the free allowance or the student's own key. */
export async function startProcessing(
  userId: string,
  labId: string,
  mode: "hosted" | "byok",
): Promise<void> {
  const database = db();
  const row = await ownedLab(userId, labId);
  if (row.templateId) {
    const t = await database.query.template.findFirst({ where: eq(template.id, row.templateId) });
    if (t?.status === "failed") return retryProcessing(userId, labId, mode);
    return; // already attached to a template that is processing or ready
  }
  const doc = await database.query.document.findFirst({ where: eq(document.id, row.documentId) });
  if (!doc?.sha256) throw conflict("The upload isn't complete yet.");

  if (mode === "hosted") {
    const a = await allowance(userId);
    if (!a.hostedAvailable) {
      throw new AppError(
        503,
        "hosted_paused",
        "Free processing is paused for the rest of the month. Use your own API key to continue.",
      );
    }
    if (a.remaining <= 0) {
      throw new AppError(
        402,
        "allowance_used",
        `You've used your ${a.limit} free labs this month. Add your own API key to keep going.`,
      );
    }
  }
  const { credentials, provider } = await credentialsFor(userId, mode);

  // Create the template, or attach to one someone else just created for the same file.
  const templateId = newId("tpl");
  const [created] = await database
    .insert(template)
    .values({ id: templateId, sha256: doc.sha256, format: doc.format, attempts: 1 })
    .onConflictDoNothing({ target: template.sha256 })
    .returning({ id: template.id });

  if (!created) {
    const other = await database.query.template.findFirst({
      where: eq(template.sha256, doc.sha256),
    });
    if (!other) throw conflict("Please try again.");
    await database.update(lab).set({ templateId: other.id }).where(eq(lab.id, labId));
    if (other.status === "failed") return retryProcessing(userId, labId, mode);
    return;
  }

  await database.insert(processingRun).values({
    id: newId("run"),
    templateId,
    userId,
    mode,
    provider,
    countsTowardAllowance: mode === "hosted",
    attempt: 1,
  });
  await database.update(lab).set({ templateId }).where(eq(lab.id, labId));
  await enqueueJob(templateId, { ...doc, sha256: doc.sha256 }, credentials, 1);
}

/**
 * Retry a failed template. Resumes from the first unpublished section. A failed run never used a
 * free lab, so a hosted retry counts toward the allowance (once per manual; see allowance()).
 */
export async function retryProcessing(
  userId: string,
  labId: string,
  mode: "hosted" | "byok",
): Promise<void> {
  const database = db();
  const row = await ownedLab(userId, labId);
  if (!row.templateId) return startProcessing(userId, labId, mode);
  const t = await database.query.template.findFirst({ where: eq(template.id, row.templateId) });
  if (!t) throw notFound("That manual");
  if (t.status !== "failed") return;
  if (t.failure && !t.failure.retryable) {
    throw badRequest(t.failure.message, "not_retryable");
  }
  if (t.attempts >= MAX_ATTEMPTS) {
    throw badRequest(
      "This manual has failed several times. Upload it again later or contact support.",
      "too_many_attempts",
    );
  }
  if (mode === "hosted") {
    const a = await allowance(userId);
    if (!a.hostedAvailable) {
      throw new AppError(503, "hosted_paused", "Free processing is paused. Use your own API key.");
    }
    if (a.remaining <= 0) {
      throw new AppError(
        402,
        "allowance_used",
        `You've used your ${a.limit} free labs this month. Add your own API key to keep going.`,
      );
    }
  }
  const doc = await database.query.document.findFirst({ where: eq(document.id, row.documentId) });
  if (!doc?.sha256) throw conflict("The upload isn't complete yet.");
  const { credentials, provider } = await credentialsFor(userId, mode);
  const attempt = t.attempts + 1;
  const [claimed] = await database
    .update(template)
    .set({ status: "processing", failure: null, attempts: attempt })
    .where(and(eq(template.id, t.id), eq(template.status, "failed")))
    .returning({ id: template.id });
  if (!claimed) return; // someone else is already retrying it
  await database.insert(processingRun).values({
    id: newId("run"),
    templateId: t.id,
    userId,
    mode,
    provider,
    countsTowardAllowance: mode === "hosted",
    attempt,
  });
  await enqueueJob(t.id, { ...doc, sha256: doc.sha256 }, credentials, attempt);
}

// ---------------------------------------------------------------------------
// The runner's view of a lab
// ---------------------------------------------------------------------------

export type LabState = {
  id: string;
  name: string;
  folderId: string | null;
  status: LabStatus;
  calculationsAllowed: boolean;
  currentStepId: string | null;
  document: { fileName: string; format: "docx" | "pdf" };
  template: TemplateView | null;
  values: Record<string, { value: FieldValue | null; calculated: boolean; confirmed: boolean }>;
  imageUrls: Record<string, string>;
  /** Drawings' strokes, by field id, so a drawing can be reopened and edited. */
  strokeUrls: Record<string, string>;
  /** Pictures from the manual (spot crops, drawing backdrops, figures), by blob path. */
  assetUrls: Record<string, string>;
  /** The student's answers to "What is this?", by field id (spec/Tech.md). */
  spots: Record<string, SpotDecision>;
  doneSteps: string[];
  renders: {
    id: string;
    version: number;
    format: "docx" | "pdf";
    fileName: string;
    sizeBytes: number;
    createdAt: string;
  }[];
};

export async function labState(userId: string, labId: string): Promise<LabState> {
  const database = db();
  const row = await ownedLab(userId, labId);
  if (row.deletedAt) throw notFound("That lab");
  const doc = await database.query.document.findFirst({ where: eq(document.id, row.documentId) });
  if (!doc) throw notFound("That lab's manual");
  const view = row.templateId ? await templateView(row.templateId) : null;
  const [values, steps, renders, decisions] = await Promise.all([
    database.select().from(labValue).where(eq(labValue.labId, labId)),
    database.select().from(labStep).where(eq(labStep.labId, labId)),
    database.select().from(render).where(eq(render.labId, labId)).orderBy(desc(render.version)),
    labSpots(labId),
  ]);
  const imageUrls: Record<string, string> = {};
  const strokeUrls: Record<string, string> = {};
  const valueMap: LabState["values"] = {};
  for (const v of values) {
    valueMap[v.fieldId] = {
      value: (v.value ?? null) as FieldValue | null,
      calculated: v.calculated,
      confirmed: v.confirmed,
    };
    const image = v.value as { blob?: unknown; strokes?: unknown } | null;
    if (image && typeof image.blob === "string") imageUrls[v.fieldId] = await viewUrl(image.blob);
    if (image && typeof image.strokes === "string") {
      strokeUrls[v.fieldId] = await viewUrl(image.strokes);
    }
  }
  return {
    id: row.id,
    name: row.name,
    folderId: row.folderId,
    status: labStatus({
      templateStatus: view?.status ?? null,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
    }),
    calculationsAllowed: row.calculationsAllowed,
    currentStepId: row.currentStepId,
    document: { fileName: doc.fileName, format: doc.format },
    template: view,
    values: valueMap,
    imageUrls,
    strokeUrls,
    assetUrls: await templateAssetUrls(view),
    spots: decisions,
    doneSteps: steps.map((s) => s.stepId),
    renders: renders.map((r) => ({
      id: r.id,
      version: r.version,
      format: r.format,
      fileName: r.fileName,
      sizeBytes: r.sizeBytes,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

// ---------------------------------------------------------------------------
// Editing
// ---------------------------------------------------------------------------

async function editableLab(userId: string, labId: string) {
  const row = await ownedLab(userId, labId);
  if (row.deletedAt) throw notFound("That lab");
  if (row.finishedAt) {
    throw conflict("This lab is finished. Reopen it to make changes.", "finished");
  }
  if (!row.templateId) throw conflict("This lab hasn't been prepared yet.");
  return row;
}

/** A published field as this lab sees it, after the student's "What is this?" answers. */
async function publishedField(labId: string, templateId: string, fieldId: string) {
  const view = await templateView(templateId);
  const decided = view ? applySpotDecisions(view.sections, await labSpots(labId)) : null;
  const field = decided ? fieldsById(decided.sections).get(fieldId) : undefined;
  if (!field) {
    if (decided?.hidden.some((f) => f.id === fieldId)) {
      throw conflict("You said this space isn't something you fill in.", "hidden_field");
    }
    throw notFound("That field");
  }
  return field;
}

/** The student's "What is this?" answers for one lab. */
export async function labSpots(labId: string): Promise<Record<string, SpotDecision>> {
  const rows = await db()
    .select({ fieldId: spotDecision.fieldId, decision: spotDecision.decision })
    .from(spotDecision)
    .where(eq(spotDecision.labId, labId));
  return Object.fromEntries(rows.map((r) => [r.fieldId, r.decision]));
}

/** Short-lived links to the template's page pictures: spot crops and drawing backdrops. */
async function templateAssetUrls(view: TemplateView | null): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const s of view?.sections ?? []) {
    for (const f of s.fields) {
      for (const blob of [f.spot?.crop?.blob, f.backdrop?.blob]) {
        if (blob && !out[blob]) out[blob] = await viewUrl(blob);
      }
    }
    // Templates prepared before figures existed have none.
    for (const fig of (s.figures as Section["figures"] | undefined) ?? []) {
      if (!out[fig.blob]) out[fig.blob] = await viewUrl(fig.blob);
    }
  }
  return out;
}

export async function saveValue(
  userId: string,
  labId: string,
  fieldId: string,
  input: { value: unknown; calculated?: boolean },
): Promise<void> {
  const row = await editableLab(userId, labId);
  const field = await publishedField(labId, row.templateId ?? "", fieldId);
  const result = validateValue(field, input.value);
  if (!result.ok) throw badRequest(result.message, "invalid_value");
  const value = result.value;
  if (value && typeof value === "object" && "blob" in value) {
    // Images (and a drawing's strokes) must be the student's own uploads for this lab.
    const images = `${labPrefix(userId, labId)}images/`;
    const isPicture = (blob: string) => blob.startsWith(images) && !blob.endsWith(".strokes.json");
    if (!isPicture(value.blob) || (value.strokes && !value.strokes.startsWith(images))) {
      throw forbidden("That image doesn't belong to this lab.");
    }
    if (!(await blobProperties(value.blob))) throw badRequest("The image upload didn't finish.");
    if (value.strokes && !(await blobProperties(value.strokes))) {
      throw badRequest("The drawing upload didn't finish.");
    }
  }
  const database = db();
  await database
    .insert(labValue)
    .values({ labId, fieldId, value, calculated: Boolean(input.calculated) })
    .onConflictDoUpdate({
      target: [labValue.labId, labValue.fieldId],
      set: { value, calculated: Boolean(input.calculated), updatedAt: new Date() },
    });
  if (!row.startedAt) {
    await database.update(lab).set({ startedAt: new Date() }).where(eq(lab.id, labId));
  }
}

export async function confirmField(
  userId: string,
  labId: string,
  fieldId: string,
  confirmed: boolean,
) {
  const row = await editableLab(userId, labId);
  await publishedField(labId, row.templateId ?? "", fieldId);
  await db()
    .insert(labValue)
    .values({ labId, fieldId, value: null, confirmed })
    .onConflictDoUpdate({
      target: [labValue.labId, labValue.fieldId],
      set: { confirmed, updatedAt: new Date() },
    });
}

/**
 * The student's answer to "What is this?" for an unsure answer space, or null to undo it.
 * "input" also confirms the field. Stored per lab; the shared template never changes (ADR 0010).
 */
export async function setSpotDecision(
  userId: string,
  labId: string,
  fieldId: string,
  decision: SpotDecision | null,
) {
  const row = await editableLab(userId, labId);
  const view = await templateView(row.templateId ?? "");
  const field = view ? fieldsById(view.sections).get(fieldId) : undefined;
  if (!field) throw notFound("That field");
  if (!field.spot) throw badRequest("Stepwise didn't ask about this space.", "not_a_spot");
  const database = db();
  if (decision === null) {
    await database
      .delete(spotDecision)
      .where(and(eq(spotDecision.labId, labId), eq(spotDecision.fieldId, fieldId)));
    return;
  }
  if (!decisionAllowed(field, decision)) {
    throw badRequest("This space can only hold writing.", "no_picture_here");
  }
  await database
    .insert(spotDecision)
    .values({ labId, fieldId, decision })
    .onConflictDoUpdate({
      target: [spotDecision.labId, spotDecision.fieldId],
      set: { decision, decidedAt: new Date() },
    });
  if (decision === "input") {
    await database
      .insert(labValue)
      .values({ labId, fieldId, value: null, confirmed: true })
      .onConflictDoUpdate({
        target: [labValue.labId, labValue.fieldId],
        set: { confirmed: true, updatedAt: new Date() },
      });
  }
}

export async function setStepDone(userId: string, labId: string, stepId: string, done: boolean) {
  const row = await editableLab(userId, labId);
  const database = db();
  if (done) {
    await database.insert(labStep).values({ labId, stepId }).onConflictDoNothing();
  } else {
    await database.delete(labStep).where(and(eq(labStep.labId, labId), eq(labStep.stepId, stepId)));
  }
  if (!row.startedAt) {
    await database.update(lab).set({ startedAt: new Date() }).where(eq(lab.id, labId));
  }
}

export async function updateLab(
  userId: string,
  labId: string,
  input: {
    name?: string;
    currentStepId?: string | null;
    calculationsAllowed?: boolean;
    due?: { at: string | null; timeZone?: string; remind?: boolean };
  },
) {
  await ownedLab(userId, labId);
  const set: Partial<typeof lab.$inferInsert> = {};
  if (input.due !== undefined) {
    const at = input.due.at === null ? null : new Date(input.due.at);
    if (at && Number.isNaN(at.getTime())) throw badRequest("That due date isn't valid.");
    set.dueAt = at;
    set.dueTimeZone = at ? validTimeZone(input.due.timeZone) : null;
    set.remindBeforeDue = input.due.remind ?? true;
    // A new date earns a new reminder.
    set.reminderSentAt = null;
  }
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw badRequest("Give the lab a name.");
    set.name = name.slice(0, 120);
  }
  if (input.currentStepId !== undefined) set.currentStepId = input.currentStepId;
  if (input.calculationsAllowed !== undefined) set.calculationsAllowed = input.calculationsAllowed;
  if (Object.keys(set).length) await db().update(lab).set(set).where(eq(lab.id, labId));
}

export async function createImageUpload(
  userId: string,
  labId: string,
  contentType: string,
): Promise<{ blob: string; uploadUrl: string }> {
  await editableLab(userId, labId);
  await limit(`image:${userId}`, 60, 3600);
  return imageUploadTarget(userId, labId, contentType);
}

const IMAGE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  // A drawing's strokes, saved beside its PNG so it can be reopened and edited.
  "application/json": "strokes.json",
};

/** A new blob path in the lab's images folder and a short-lived write-only URL for it. */
export async function imageUploadTarget(userId: string, labId: string, contentType: string) {
  const ext = IMAGE_EXT[contentType];
  if (!ext) throw badRequest("Use a PNG or JPEG image.", "unsupported_type");
  const blob = `${labPrefix(userId, labId)}images/${newId("img")}.${ext}`;
  return { blob, uploadUrl: await uploadUrl(blob) };
}

// ---------------------------------------------------------------------------
// Finish, render, download
// ---------------------------------------------------------------------------

export type FinishResult =
  | { ok: true; renders: LabState["renders"] }
  | { ok: false; issues: { fieldId: string; message: string }[] };

export async function finishLab(
  userId: string,
  labId: string,
  input: { pdfCopy: boolean },
): Promise<FinishResult> {
  await limit(`finish:${userId}`, 30, 3600);
  const database = db();
  const row = await ownedLab(userId, labId);
  if (row.deletedAt) throw notFound("That lab");
  if (!row.templateId) throw conflict("This lab hasn't been prepared yet.");
  const t = await database.query.template.findFirst({ where: eq(template.id, row.templateId) });
  if (t?.status !== "ready" || !t.template) {
    throw conflict("Stepwise is still preparing this manual. Finish will be available soon.");
  }
  const doc = await database.query.document.findFirst({ where: eq(document.id, row.documentId) });
  if (!doc) throw notFound("That lab's manual");

  // The student's "What is this?" answers shape what is written: a hidden space gets nothing,
  // and a space turned into a picture takes only an image (an earlier typed answer stays saved).
  const decided = applySpotDecisions(t.template.sections, await labSpots(labId));
  const fields = fieldsById(decided.sections);
  const rows = await database.select().from(labValue).where(eq(labValue.labId, labId));
  const values: Record<string, EngineFieldValue> = {};
  for (const v of rows) {
    const field = fields.get(v.fieldId);
    if (!field || !hasValue(v.value) || !validateValue(field, v.value).ok) continue;
    values[v.fieldId] = v.value as EngineFieldValue;
  }

  const [latest] = await database
    .select({ version: max(render.version) })
    .from(render)
    .where(eq(render.labId, labId));
  const version = (latest?.version ?? 0) + 1;
  const base = `${labPrefix(userId, labId)}renders/v${version}/`;
  const targets: { format: "docx" | "pdf"; fileName: string }[] = [
    { format: doc.format, fileName: doc.fileName },
  ];
  if (input.pdfCopy && doc.format === "docx") {
    targets.push({ format: "pdf", fileName: doc.fileName.replace(/\.docx$/i, ".pdf") });
  }

  const created: (typeof render.$inferInsert)[] = [];
  for (const target of targets) {
    const result = await renderLab({
      template: { ...t.template, sections: decided.sections },
      document_blob: doc.blobPath,
      values,
      output_blob: `${base}${target.fileName}`,
      output_format: target.format,
    });
    if (!result.ok || !result.output_blob) {
      return {
        ok: false,
        issues: result.issues.map((i) => ({ fieldId: i.field_id, message: i.message })),
      };
    }
    created.push({
      id: newId("rnd"),
      labId,
      version,
      format: target.format,
      blobPath: result.output_blob,
      fileName: target.fileName,
      sizeBytes: result.size_bytes ?? 0,
    });
  }
  await database.insert(render).values(created);
  await database
    .update(lab)
    .set({ finishedAt: new Date(), startedAt: row.startedAt ?? new Date() })
    .where(eq(lab.id, labId));
  const state = await labState(userId, labId);
  return { ok: true, renders: state.renders };
}

export async function reopenLab(userId: string, labId: string) {
  await ownedLab(userId, labId);
  await db().update(lab).set({ finishedAt: null }).where(eq(lab.id, labId));
}

/**
 * A short-lived download link for one render. ``onlyLabId`` restricts it to one lab, for a
 * computer that joined that lab's room.
 */
export async function renderDownloadUrl(
  userId: string | null,
  renderId: string,
  onlyLabId?: string,
): Promise<string> {
  if (!userId) throw new UnauthorizedError();
  const database = db();
  const [row] = await database
    .select({ render, labUserId: lab.userId })
    .from(render)
    .innerJoin(lab, eq(lab.id, render.labId))
    .where(eq(render.id, renderId));
  if (row?.labUserId !== userId) throw notFound("That file");
  if (onlyLabId && row.render.labId !== onlyLabId) throw notFound("That file");
  return downloadUrl(row.render.blobPath, row.render.fileName, CONTENT_TYPES[row.render.format]);
}

// ---------------------------------------------------------------------------
// Duplicate
// ---------------------------------------------------------------------------

export async function duplicateLab(userId: string, labId: string, withAnswers: boolean) {
  const database = db();
  const source = await ownedLab(userId, labId);
  if (source.deletedAt) throw notFound("That lab");
  const id = newId("lab");
  await database.insert(lab).values({
    id,
    userId,
    folderId: source.folderId,
    name: `${source.name} (copy)`.slice(0, 120),
    sortKey: await nextSortKey(userId, source.folderId),
    documentId: source.documentId,
    templateId: source.templateId,
    calculationsAllowed: source.calculationsAllowed,
  });
  if (withAnswers) {
    const values = await database.select().from(labValue).where(eq(labValue.labId, labId));
    const copies = values.filter((v) => {
      const image = v.value as { blob?: unknown } | null;
      return !(image && typeof image.blob === "string"); // images belong to the source lab
    });
    if (copies.length) {
      await database.insert(labValue).values(
        copies.map((v) => ({
          labId: id,
          fieldId: v.fieldId,
          value: v.value,
          calculated: v.calculated,
          confirmed: v.confirmed,
        })),
      );
    }
    const steps = await database.select().from(labStep).where(eq(labStep.labId, labId));
    if (steps.length) {
      await database.insert(labStep).values(steps.map((s) => ({ labId: id, stepId: s.stepId })));
    }
    const spots = await database.select().from(spotDecision).where(eq(spotDecision.labId, labId));
    if (spots.length) {
      await database
        .insert(spotDecision)
        .values(spots.map((d) => ({ labId: id, fieldId: d.fieldId, decision: d.decision })));
    }
    if (copies.length || steps.length) {
      await database.update(lab).set({ startedAt: new Date() }).where(eq(lab.id, id));
    }
  }
  return id;
}

/** Labs that use the same document, used to decide when a document's file can be deleted. */
export async function documentReferences(documentId: string): Promise<number> {
  const [row] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(lab)
    .where(eq(lab.documentId, documentId));
  return row?.n ?? 0;
}

function validTimeZone(tz: string | undefined): string | null {
  if (!tz) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

/** The labs a student can open on another computer, most recently used first. */
export async function labChoices(userId: string): Promise<{ id: string; name: string }[]> {
  return db()
    .select({ id: lab.id, name: lab.name })
    .from(lab)
    .where(and(eq(lab.userId, userId), isNull(lab.deletedAt)))
    .orderBy(desc(lab.updatedAt))
    .limit(100);
}
