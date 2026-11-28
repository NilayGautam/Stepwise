import "server-only";

import { and, asc, eq, ilike, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";

import { labStatus, type LabStatus } from "@/lib/status";

import { deleteBlob, deletePrefix } from "./azure";
import { newId } from "./crypto";
import { db } from "./db/client";
import { document, folder, lab, labStep, spotDecision, template } from "./db/schema";
import { badRequest, notFound } from "./errors";
import { documentReferences, nextSortKey } from "./labs";
import { labPrefix } from "./purge";
import { minutesLeft, withoutHidden } from "@/lib/lab-time";

import { templateSteps } from "./templates";

export const TRASH_DAYS = 30;
const MAX_DEPTH = 8;

export type FolderItem = {
  type: "folder";
  id: string;
  name: string;
  parentId: string | null;
  sortKey: string;
  labCount: number;
};

export type LabItem = {
  type: "lab";
  id: string;
  name: string;
  folderId: string | null;
  sortKey: string;
  status: LabStatus;
  title: string | null;
  format: "docx" | "pdf";
  progress: { done: number; total: number; minutesLeft: number | null };
  due: { at: string; remind: boolean } | null;
  updatedAt: string;
};

export type FolderNode = { id: string; name: string; parentId: string | null; sortKey: string };

async function ownedFolder(userId: string, folderId: string) {
  const row = await db().query.folder.findFirst({
    where: and(eq(folder.id, folderId), eq(folder.userId, userId)),
  });
  if (!row) throw notFound("That folder");
  return row;
}

/** Every live folder, for the sidebar tree and the "Move to" picker. */
export async function folderTree(userId: string): Promise<FolderNode[]> {
  return db()
    .select({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId,
      sortKey: folder.sortKey,
    })
    .from(folder)
    .where(and(eq(folder.userId, userId), isNull(folder.deletedAt)))
    .orderBy(asc(folder.sortKey));
}

async function toLabItems(
  rows: {
    lab: typeof lab.$inferSelect;
    templateStatus: "processing" | "ready" | "failed" | null;
    title: string | null;
    format: "docx" | "pdf";
  }[],
): Promise<LabItem[]> {
  const database = db();
  const templateIds = [
    ...new Set(rows.map((r) => r.lab.templateId).filter((x): x is string => !!x)),
  ];
  const stepsOf = await templateSteps(templateIds);
  const labIds = rows.map((r) => r.lab.id);
  const doneRows = labIds.length
    ? await database
        .select({ labId: labStep.labId, stepId: labStep.stepId })
        .from(labStep)
        .where(inArray(labStep.labId, labIds))
    : [];
  const done = new Map<string, Set<string>>();
  for (const d of doneRows) done.set(d.labId, (done.get(d.labId) ?? new Set()).add(d.stepId));
  // Spaces a student said are not inputs take their steps with them (lib/spots.ts).
  const hiddenRows = labIds.length
    ? await database
        .select({ labId: spotDecision.labId, fieldId: spotDecision.fieldId })
        .from(spotDecision)
        .where(and(inArray(spotDecision.labId, labIds), eq(spotDecision.decision, "not_input")))
    : [];
  const hidden = new Map<string, Set<string>>();
  for (const h of hiddenRows) {
    hidden.set(h.labId, (hidden.get(h.labId) ?? new Set()).add(h.fieldId));
  }
  return rows.map(({ lab: l, templateStatus, title, format }) => {
    const steps = withoutHidden(
      l.templateId ? (stepsOf.get(l.templateId) ?? []) : [],
      hidden.get(l.id) ?? new Set(),
    );
    const doneSet = done.get(l.id) ?? new Set<string>();
    return {
      type: "lab" as const,
      id: l.id,
      name: l.name,
      folderId: l.folderId,
      sortKey: l.sortKey,
      status: labStatus({ templateStatus, startedAt: l.startedAt, finishedAt: l.finishedAt }),
      title,
      format,
      progress: {
        done: steps.filter((s) => doneSet.has(s.id)).length,
        total: steps.length,
        minutesLeft: l.finishedAt ? null : minutesLeft(steps, doneSet),
      },
      due: l.dueAt ? { at: l.dueAt.toISOString(), remind: l.remindBeforeDue } : null,
      updatedAt: l.updatedAt.toISOString(),
    };
  });
}

function labRows() {
  return db()
    .select({
      lab,
      templateStatus: template.status,
      title: template.title,
      format: document.format,
    })
    .from(lab)
    .innerJoin(document, eq(document.id, lab.documentId))
    .leftJoin(template, eq(template.id, lab.templateId));
}

/** The contents of one folder (or the locker root). */
export async function listFolder(userId: string, folderId: string | null) {
  const database = db();
  let current: { id: string; name: string } | null = null;
  const breadcrumbs: { id: string; name: string }[] = [];
  if (folderId) {
    const f = await ownedFolder(userId, folderId);
    if (f.deletedAt) throw notFound("That folder");
    current = { id: f.id, name: f.name };
    const tree = await folderTree(userId);
    const byId = new Map(tree.map((n) => [n.id, n]));
    let node = byId.get(f.id);
    while (node) {
      breadcrumbs.unshift({ id: node.id, name: node.name });
      node = node.parentId ? byId.get(node.parentId) : undefined;
    }
  }
  const parentFilter = folderId ? eq(folder.parentId, folderId) : isNull(folder.parentId);
  const folders = await database
    .select({
      folder,
      labCount: sql<number>`(select count(*) from ${lab} where ${lab.folderId} = ${folder.id} and ${lab.deletedAt} is null)::int`,
    })
    .from(folder)
    .where(and(eq(folder.userId, userId), parentFilter, isNull(folder.deletedAt)))
    .orderBy(asc(folder.sortKey));
  const labFilter = folderId ? eq(lab.folderId, folderId) : isNull(lab.folderId);
  const labs = await labRows()
    .where(and(eq(lab.userId, userId), labFilter, isNull(lab.deletedAt)))
    .orderBy(asc(lab.sortKey));
  return {
    folder: current,
    breadcrumbs,
    folders: folders.map((r): FolderItem => ({
      type: "folder",
      id: r.folder.id,
      name: r.folder.name,
      parentId: r.folder.parentId,
      sortKey: r.folder.sortKey,
      labCount: r.labCount,
    })),
    labs: await toLabItems(labs),
  };
}

export async function recentLabs(userId: string, count = 6): Promise<LabItem[]> {
  const rows = await labRows()
    .where(and(eq(lab.userId, userId), isNull(lab.deletedAt)))
    .orderBy(sql`${lab.updatedAt} desc`)
    .limit(count);
  return toLabItems(rows);
}

function cleanName(name: string, what: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) throw badRequest(`Give the ${what} a name.`);
  return trimmed.slice(0, 80);
}

async function depthOf(userId: string, folderId: string | null): Promise<number> {
  if (!folderId) return 0;
  const tree = await folderTree(userId);
  const byId = new Map(tree.map((n) => [n.id, n]));
  let depth = 0;
  let node = byId.get(folderId);
  while (node) {
    depth++;
    node = node.parentId ? byId.get(node.parentId) : undefined;
  }
  return depth;
}

export async function createFolder(userId: string, parentId: string | null, name: string) {
  if (parentId) {
    const parent = await ownedFolder(userId, parentId);
    if (parent.deletedAt) throw notFound("That folder");
  }
  if ((await depthOf(userId, parentId)) >= MAX_DEPTH) {
    throw badRequest(`Folders can be nested up to ${MAX_DEPTH} levels deep.`);
  }
  const id = newId("fld");
  await db()
    .insert(folder)
    .values({
      id,
      userId,
      parentId,
      name: cleanName(name, "folder"),
      sortKey: await nextSortKey(userId, parentId),
    });
  return id;
}

export async function renameFolder(userId: string, folderId: string, name: string) {
  await ownedFolder(userId, folderId);
  await db()
    .update(folder)
    .set({ name: cleanName(name, "folder") })
    .where(eq(folder.id, folderId));
}

function descendants(tree: FolderNode[], rootId: string): Set<string> {
  const out = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of tree) {
      if (n.parentId && out.has(n.parentId) && !out.has(n.id)) {
        out.add(n.id);
        grew = true;
      }
    }
  }
  return out;
}

/**
 * Move a lab or folder into ``targetFolderId`` (null is the locker root), placed between the
 * sibling items ``afterId`` and ``beforeId`` (both optional, both of the same type).
 */
export async function moveItem(
  userId: string,
  item: { type: "lab" | "folder"; id: string },
  target: { folderId: string | null; afterId?: string | null; beforeId?: string | null },
) {
  const database = db();
  if (target.folderId) {
    const dest = await ownedFolder(userId, target.folderId);
    if (dest.deletedAt) throw notFound("That folder");
  }

  async function siblingKey(id: string | null | undefined): Promise<string | null> {
    if (!id) return null;
    if (item.type === "lab") {
      const row = await database.query.lab.findFirst({
        where: and(eq(lab.id, id), eq(lab.userId, userId)),
      });
      return row?.sortKey ?? null;
    }
    const row = await database.query.folder.findFirst({
      where: and(eq(folder.id, id), eq(folder.userId, userId)),
    });
    return row?.sortKey ?? null;
  }

  const lo = await siblingKey(target.afterId);
  const hi = await siblingKey(target.beforeId);
  let sortKey: string;
  try {
    sortKey =
      lo === null && hi === null
        ? await nextSortKey(userId, target.folderId)
        : generateKeyBetween(lo, hi && lo && hi <= lo ? null : hi);
  } catch {
    sortKey = await nextSortKey(userId, target.folderId);
  }

  if (item.type === "lab") {
    const row = await database.query.lab.findFirst({
      where: and(eq(lab.id, item.id), eq(lab.userId, userId)),
    });
    if (!row || row.deletedAt) throw notFound("That lab");
    await database
      .update(lab)
      .set({ folderId: target.folderId, sortKey })
      .where(eq(lab.id, item.id));
    return;
  }

  const moving = await ownedFolder(userId, item.id);
  if (moving.deletedAt) throw notFound("That folder");
  if (target.folderId) {
    const tree = await folderTree(userId);
    if (descendants(tree, item.id).has(target.folderId)) {
      throw badRequest("A folder can't be moved inside itself.");
    }
    const subtreeHeight = (() => {
      const depthBelow = (id: string): number =>
        1 + Math.max(0, ...tree.filter((n) => n.parentId === id).map((n) => depthBelow(n.id)));
      return depthBelow(item.id);
    })();
    if ((await depthOf(userId, target.folderId)) + subtreeHeight > MAX_DEPTH) {
      throw badRequest(`Folders can be nested up to ${MAX_DEPTH} levels deep.`);
    }
  }
  await database
    .update(folder)
    .set({ parentId: target.folderId, sortKey })
    .where(eq(folder.id, item.id));
}

// ---------------------------------------------------------------------------
// Trash
// ---------------------------------------------------------------------------

export async function trashItem(userId: string, item: { type: "lab" | "folder"; id: string }) {
  const database = db();
  const now = new Date();
  if (item.type === "lab") {
    const row = await database.query.lab.findFirst({
      where: and(eq(lab.id, item.id), eq(lab.userId, userId)),
    });
    if (!row) throw notFound("That lab");
    await database.update(lab).set({ deletedAt: now }).where(eq(lab.id, item.id));
    return;
  }
  await ownedFolder(userId, item.id);
  const tree = await database
    .select({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId,
      sortKey: folder.sortKey,
    })
    .from(folder)
    .where(and(eq(folder.userId, userId), isNull(folder.deletedAt)));
  const ids = [...descendants(tree, item.id)];
  // Everything deleted together shares one timestamp, so it can be restored together.
  await database.update(folder).set({ deletedAt: now }).where(inArray(folder.id, ids));
  await database
    .update(lab)
    .set({ deletedAt: now })
    .where(and(eq(lab.userId, userId), inArray(lab.folderId, ids), isNull(lab.deletedAt)));
}

export type TrashEntry = {
  type: "lab" | "folder";
  id: string;
  name: string;
  deletedAt: string;
  purgeAt: string;
  contains: number;
};

/** Top-level trashed items (contents of a trashed folder are shown as part of the folder). */
export async function listTrash(userId: string): Promise<TrashEntry[]> {
  const database = db();
  const folders = await database
    .select()
    .from(folder)
    .where(and(eq(folder.userId, userId), isNotNull(folder.deletedAt)));
  const labs = await database
    .select()
    .from(lab)
    .where(and(eq(lab.userId, userId), isNotNull(lab.deletedAt)));
  const deletedFolder = new Map(folders.map((f) => [f.id, f]));
  const sameBatch = (parentId: string | null, at: Date | null) => {
    const parent = parentId ? deletedFolder.get(parentId) : undefined;
    return Boolean(parent && at && parent.deletedAt?.getTime() === at.getTime());
  };
  const purgeAt = (d: Date) => new Date(d.getTime() + TRASH_DAYS * 86_400_000).toISOString();
  const entries: TrashEntry[] = [];
  for (const f of folders) {
    if (!f.deletedAt || sameBatch(f.parentId, f.deletedAt)) continue;
    const tree = folders.map((x) => ({
      id: x.id,
      name: x.name,
      parentId: x.parentId,
      sortKey: x.sortKey,
    }));
    const ids = descendants(tree, f.id);
    const contains = ids.size - 1 + labs.filter((l) => l.folderId && ids.has(l.folderId)).length;
    entries.push({
      type: "folder",
      id: f.id,
      name: f.name,
      deletedAt: f.deletedAt.toISOString(),
      purgeAt: purgeAt(f.deletedAt),
      contains,
    });
  }
  for (const l of labs) {
    if (!l.deletedAt || sameBatch(l.folderId, l.deletedAt)) continue;
    entries.push({
      type: "lab",
      id: l.id,
      name: l.name,
      deletedAt: l.deletedAt.toISOString(),
      purgeAt: purgeAt(l.deletedAt),
      contains: 0,
    });
  }
  return entries.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

export async function restoreItem(userId: string, item: { type: "lab" | "folder"; id: string }) {
  const database = db();
  const liveFolder = async (id: string | null) => {
    if (!id) return null;
    const f = await database.query.folder.findFirst({
      where: and(eq(folder.id, id), eq(folder.userId, userId), isNull(folder.deletedAt)),
    });
    return f?.id ?? null;
  };
  if (item.type === "lab") {
    const row = await database.query.lab.findFirst({
      where: and(eq(lab.id, item.id), eq(lab.userId, userId)),
    });
    if (!row?.deletedAt) throw notFound("That lab");
    const folderId = await liveFolder(row.folderId);
    await database
      .update(lab)
      .set({ deletedAt: null, folderId, sortKey: await nextSortKey(userId, folderId) })
      .where(eq(lab.id, item.id));
    return;
  }
  const row = await ownedFolder(userId, item.id);
  if (!row.deletedAt) throw notFound("That folder");
  const at = row.deletedAt;
  const all = await database
    .select({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId,
      sortKey: folder.sortKey,
      deletedAt: folder.deletedAt,
    })
    .from(folder)
    .where(eq(folder.userId, userId));
  const ids = [...descendants(all, item.id)].filter(
    (id) => all.find((f) => f.id === id)?.deletedAt?.getTime() === at.getTime(),
  );
  const parentId = await liveFolder(row.parentId);
  await database.update(folder).set({ deletedAt: null }).where(inArray(folder.id, ids));
  await database
    .update(folder)
    .set({ parentId, sortKey: await nextSortKey(userId, parentId) })
    .where(eq(folder.id, item.id));
  await database
    .update(lab)
    .set({ deletedAt: null })
    .where(and(eq(lab.userId, userId), inArray(lab.folderId, ids), eq(lab.deletedAt, at)));
}

async function purgeLab(userId: string, labId: string) {
  const database = db();
  const row = await database.query.lab.findFirst({
    where: and(eq(lab.id, labId), eq(lab.userId, userId)),
  });
  if (!row) return;
  await deletePrefix(labPrefix(userId, labId));
  await database.delete(lab).where(eq(lab.id, labId));
  if ((await documentReferences(row.documentId)) === 0) {
    const doc = await database.query.document.findFirst({
      where: eq(document.id, row.documentId),
    });
    if (doc) {
      await deleteBlob(doc.blobPath);
      await database.delete(document).where(eq(document.id, doc.id));
    }
  }
}

/** Permanently delete a trashed item and everything in it. */
export async function purgeItem(userId: string, item: { type: "lab" | "folder"; id: string }) {
  const database = db();
  if (item.type === "lab") {
    const row = await database.query.lab.findFirst({
      where: and(eq(lab.id, item.id), eq(lab.userId, userId)),
    });
    if (!row?.deletedAt) throw notFound("That lab");
    await purgeLab(userId, item.id);
    return;
  }
  const row = await ownedFolder(userId, item.id);
  if (!row.deletedAt) throw notFound("That folder");
  const all = await database
    .select({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId,
      sortKey: folder.sortKey,
    })
    .from(folder)
    .where(eq(folder.userId, userId));
  const ids = [...descendants(all, item.id)];
  const labs = await database
    .select({ id: lab.id })
    .from(lab)
    .where(and(eq(lab.userId, userId), inArray(lab.folderId, ids), isNotNull(lab.deletedAt)));
  for (const l of labs) await purgeLab(userId, l.id);
  // Live labs left in these folders (restored individually) move to the root.
  await database
    .update(lab)
    .set({ folderId: null })
    .where(and(eq(lab.userId, userId), inArray(lab.folderId, ids)));
  await database.delete(folder).where(inArray(folder.id, ids));
}

/** Purge everything in every user's trash older than TRASH_DAYS. Run daily. */
export async function purgeExpired(): Promise<number> {
  const database = db();
  const cutoff = new Date(Date.now() - TRASH_DAYS * 86_400_000);
  let purged = 0;
  const folders = await database
    .select({ id: folder.id, userId: folder.userId })
    .from(folder)
    .where(lt(folder.deletedAt, cutoff));
  for (const f of folders) {
    const still = await database.query.folder.findFirst({ where: eq(folder.id, f.id) });
    if (still) {
      await purgeItem(f.userId, { type: "folder", id: f.id });
      purged++;
    }
  }
  const labs = await database
    .select({ id: lab.id, userId: lab.userId })
    .from(lab)
    .where(lt(lab.deletedAt, cutoff));
  for (const l of labs) {
    await purgeLab(l.userId, l.id);
    purged++;
  }
  return purged;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export async function search(userId: string, query: string) {
  const q = query.trim().slice(0, 80);
  if (!q) return { folders: [], labs: [] };
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const database = db();
  const folders = await database
    .select({ id: folder.id, name: folder.name, parentId: folder.parentId })
    .from(folder)
    .where(and(eq(folder.userId, userId), isNull(folder.deletedAt), ilike(folder.name, pattern)))
    .limit(10);
  const labs = await labRows()
    .where(
      and(
        eq(lab.userId, userId),
        isNull(lab.deletedAt),
        or(ilike(lab.name, pattern), ilike(template.title, pattern)),
      ),
    )
    .orderBy(sql`${lab.updatedAt} desc`)
    .limit(20);
  return { folders, labs: await toLabItems(labs) };
}
