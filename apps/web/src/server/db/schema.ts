/**
 * Database schema. The web app owns all persistent state (spec/Tech.md, Architecture).
 * Better Auth's tables come first and follow its required shape.
 */
import type {
  EncryptedKey,
  FailureCause,
  LabTemplate,
  Outline,
  Section,
  Usage,
} from "@stepwise/schema";
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ---------------------------------------------------------------------------
// Better Auth
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

// ---------------------------------------------------------------------------
// Lab Locker
// ---------------------------------------------------------------------------

export const folder = pgTable(
  "folder",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    parentId: text("parent_id"),
    name: text("name").notNull(),
    sortKey: text("sort_key").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("folder_user_parent_idx").on(t.userId, t.parentId),
    index("folder_search_idx").using("gin", sql`to_tsvector('simple', ${t.name})`),
  ],
);

export const documentFormat = pgEnum("document_format", ["docx", "pdf"]);

/** One uploaded file. Immutable. */
export const document = pgTable(
  "document",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    blobPath: text("blob_path").notNull(),
    fileName: text("file_name").notNull(),
    format: documentFormat("format").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256"),
    createdAt: createdAt(),
  },
  (t) => [index("document_user_idx").on(t.userId), index("document_sha_idx").on(t.sha256)],
);

export const templateStatus = pgEnum("template_status", ["processing", "ready", "failed"]);

export type TemplateFailure = {
  cause: FailureCause;
  code: string;
  message: string;
  retryable: boolean;
};

/**
 * The structured version of one manual, shared by every lab whose document has the same hash.
 * Derived only from the document; never contains a student's answers.
 */
export const template = pgTable(
  "template",
  {
    id: text("id").primaryKey(),
    sha256: text("sha256").notNull(),
    format: documentFormat("format").notNull(),
    status: templateStatus("status").notNull().default("processing"),
    title: text("title"),
    pageCount: integer("page_count"),
    outline: jsonb("outline").$type<Outline>(),
    totalSections: integer("total_sections"),
    publishedSections: integer("published_sections").notNull().default(0),
    template: jsonb("template").$type<LabTemplate>(),
    failure: jsonb("failure").$type<TemplateFailure>(),
    attempts: integer("attempts").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("template_sha_idx").on(t.sha256)],
);

/** Published sections, written as they arrive so students can start early. Frozen once written. */
export const templateSection = pgTable(
  "template_section",
  {
    templateId: text("template_id")
      .notNull()
      .references(() => template.id, { onDelete: "cascade" }),
    index: integer("index").notNull(),
    section: jsonb("section").$type<Section>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.templateId, t.index] })],
);

export const processingMode = pgEnum("processing_mode", ["hosted", "byok"]);

/** Each time processing starts or resumes for a template, and who it was charged to. */
export const processingRun = pgTable(
  "processing_run",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id")
      .notNull()
      .references(() => template.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    mode: processingMode("mode").notNull(),
    provider: text("provider").notNull(),
    /** True only for the first hosted run of a new template; retries never count. */
    countsTowardAllowance: boolean("counts_toward_allowance").notNull().default(false),
    attempt: integer("attempt").notNull(),
    status: text("status").notNull().default("running"),
    costUsd: real("cost_usd").notNull().default(0),
    usage: jsonb("usage").$type<Usage[]>(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("processing_run_user_month_idx").on(t.userId, t.startedAt),
    index("processing_run_template_idx").on(t.templateId),
  ],
);

export const lab = pgTable(
  "lab",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    folderId: text("folder_id"),
    name: text("name").notNull(),
    sortKey: text("sort_key").notNull(),
    documentId: text("document_id")
      .notNull()
      .references(() => document.id, { onDelete: "cascade" }),
    /** Null until the student starts processing (after seeing the allowance or cost). */
    templateId: text("template_id").references(() => template.id, { onDelete: "set null" }),
    calculationsAllowed: boolean("calculations_allowed").notNull().default(true),
    currentStepId: text("current_step_id"),
    /** Optional due date (spec/Tech.md, Due dates), with the student's time zone for emails. */
    dueAt: timestamp("due_at", { withTimezone: true }),
    dueTimeZone: text("due_time_zone"),
    remindBeforeDue: boolean("remind_before_due").notNull().default(true),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("lab_user_folder_idx").on(t.userId, t.folderId),
    index("lab_template_idx").on(t.templateId),
    index("lab_due_idx").on(t.dueAt),
    index("lab_search_idx").using("gin", sql`to_tsvector('simple', ${t.name})`),
  ],
);

/** A student's value for one field. ``value`` is null when only a confirmation is stored. */
export const labValue = pgTable(
  "lab_value",
  {
    labId: text("lab_id")
      .notNull()
      .references(() => lab.id, { onDelete: "cascade" }),
    fieldId: text("field_id").notNull(),
    value: jsonb("value").$type<unknown>(),
    calculated: boolean("calculated").notNull().default(false),
    confirmed: boolean("confirmed").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.labId, t.fieldId] })],
);

export const labStep = pgTable(
  "lab_step",
  {
    labId: text("lab_id")
      .notNull()
      .references(() => lab.id, { onDelete: "cascade" }),
    stepId: text("step_id").notNull(),
    doneAt: timestamp("done_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.labId, t.stepId] })],
);

export const render = pgTable(
  "render",
  {
    id: text("id").primaryKey(),
    labId: text("lab_id")
      .notNull()
      .references(() => lab.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    format: documentFormat("format").notNull(),
    blobPath: text("blob_path").notNull(),
    fileName: text("file_name").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("render_lab_idx").on(t.labId)],
);

/**
 * A room lets the lab's owner open that one lab on another computer without signing in: the
 * room code finds the room, and the answer to the owner's secret question unlocks it
 * (spec/Tech.md, Room codes). One room per lab; changing the code or question revokes every
 * device that joined.
 */
export const labRoom = pgTable(
  "lab_room",
  {
    labId: text("lab_id")
      .primaryKey()
      .references(() => lab.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Normalized: uppercase, no separator. */
    code: text("code").notNull(),
    question: text("question").notNull(),
    /** scrypt hash of the normalized answer. */
    answerHash: text("answer_hash").notNull(),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("lab_room_code_idx").on(t.code), index("lab_room_user_idx").on(t.userId)],
);

/**
 * A computer with access to one lab, joined with the room code or approved from the owner's
 * phone. The cookie holds a random token; only its hash is stored.
 */
export const roomSession = pgTable(
  "room_session",
  {
    id: text("id").primaryKey(),
    labId: text("lab_id")
      .notNull()
      .references(() => lab.id, { onDelete: "cascade" }),
    via: text("via", { enum: ["code", "phone"] })
      .notNull()
      .default("code"),
    tokenHash: text("token_hash").notNull(),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("room_session_token_idx").on(t.tokenHash),
    index("room_session_lab_idx").on(t.labId),
  ],
);

/**
 * A shared computer asking to open a lab, approved from the owner's signed-in phone
 * (spec/Tech.md, Room codes). The computer holds a cookie token; the phone enters the short
 * code. Lives for ten minutes.
 */
export const devicePairing = pgTable(
  "device_pairing",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    tokenHash: text("token_hash").notNull(),
    userAgent: text("user_agent"),
    approvedLabId: text("approved_lab_id").references(() => lab.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex("device_pairing_code_idx").on(t.code)],
);

/**
 * The student's answer to "What is this?" for one unsure answer space in their lab
 * (spec/Tech.md, "What is this?"). Per lab only: the shared template never changes (ADR 0010).
 */
export const spotDecision = pgTable(
  "spot_decision",
  {
    labId: text("lab_id")
      .notNull()
      .references(() => lab.id, { onDelete: "cascade" }),
    fieldId: text("field_id").notNull(),
    decision: text("decision", { enum: ["input", "image", "not_input"] }).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.labId, t.fieldId] })],
);

/**
 * A phone connected to one lab's session by QR code, without signing in, that can only send
 * images to that lab (spec/Tech.md, Phone camera for a session; ADR 0009). The QR link holds a
 * random token and the phone holds a cookie token; only their hashes are stored.
 */
export const phoneLink = pgTable(
  "phone_link",
  {
    id: text("id").primaryKey(),
    labId: text("lab_id")
      .notNull()
      .references(() => lab.id, { onDelete: "cascade" }),
    /** The computer session that made the link: "auth:<session id>" or "room:<room session id>". */
    computer: text("computer").notNull(),
    tokenHash: text("token_hash").notNull(),
    /** Hash of the cookie token of the phone that claimed the link; null until one does. */
    phoneHash: text("phone_hash"),
    phoneAgent: text("phone_agent"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    createdAt: createdAt(),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("phone_link_token_idx").on(t.tokenHash),
    index("phone_link_lab_idx").on(t.labId),
  ],
);

/** An image a connected phone sent, so the phone can show its uploads and the computer can say so. */
export const phoneUpload = pgTable(
  "phone_upload",
  {
    id: text("id").primaryKey(),
    linkId: text("link_id")
      .notNull()
      .references(() => phoneLink.id, { onDelete: "cascade" }),
    labId: text("lab_id")
      .notNull()
      .references(() => lab.id, { onDelete: "cascade" }),
    fieldId: text("field_id").notNull(),
    blob: text("blob").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("phone_upload_lab_idx").on(t.labId, t.createdAt)],
);

/** A student's own API key, stored only as ciphertext the web app cannot decrypt. */
export const apiKey = pgTable("api_key", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  encrypted: jsonb("encrypted").$type<EncryptedKey>().notNull(),
  hint: text("hint").notNull(),
  validatedAt: timestamp("validated_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Development only: emails are stored here instead of being sent (EMAIL_MODE=dev). */
export const devMailbox = pgTable("dev_mailbox", {
  id: text("id").primaryKey(),
  to: text("to").notNull(),
  subject: text("subject").notNull(),
  text: text("text").notNull(),
  createdAt: createdAt(),
});

/** Simple fixed-window rate limiting. */
export const rateLimit = pgTable("rate_limit", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
});
