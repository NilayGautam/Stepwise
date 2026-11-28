import { eq } from "drizzle-orm";

import { db } from "@/server/db/client";
import { apiKey, document } from "@/server/db/schema";
import { estimateCost } from "@/server/engine/client";
import { badRequest, notFound } from "@/server/errors";
import { userRoute } from "@/server/http";
import { ownedLab } from "@/server/labs";

/** What processing this manual would cost on the student's own key. */
export const GET = userRoute<{ labId: string }>(async ({ userId, params }) => {
  const row = await ownedLab(userId, params.labId);
  const database = db();
  const key = await database.query.apiKey.findFirst({ where: eq(apiKey.userId, userId) });
  if (!key) throw badRequest("Add your API key in Settings first.", "no_key");
  const doc = await database.query.document.findFirst({ where: eq(document.id, row.documentId) });
  if (!doc) throw notFound("That lab's manual");
  const estimate = await estimateCost({
    provider: key.provider as "anthropic",
    document_blob: doc.blobPath,
    format: doc.format,
  });
  return { lowUsd: estimate.low_usd, highUsd: estimate.high_usd, model: estimate.model };
});
