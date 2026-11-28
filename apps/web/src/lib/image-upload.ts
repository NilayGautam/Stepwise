import type { ImageValue } from "@stepwise/schema";

import { api } from "./api";

export type PreparedImage = {
  blob: Blob;
  type: "image/png" | "image/jpeg";
  width: number;
  height: number;
};

/** Longest side of any image Stepwise stores (spec/Tech.md, Phone camera: Images). */
export const MAX_IMAGE_PX = 2000;

/**
 * Downsize to at most 2000 px and re-encode in the browser. Re-encoding through a canvas also
 * drops location and camera metadata.
 */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_PX / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser can't process images.");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Couldn't read that image."))),
      type,
      0.9,
    ),
  );
  return { blob, type, width, height };
}

/** PUT a file to a short-lived write-only upload URL. */
export async function putBlob(uploadUrl: string, body: Blob, contentType: string): Promise<void> {
  const res = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "x-ms-blob-type": "BlockBlob", "Content-Type": contentType },
    body,
  });
  if (!res.ok) throw new Error("Upload failed. Try again.");
}

/**
 * Upload a prepared image (and a drawing's strokes) through an endpoint that hands out upload
 * URLs: `/api/labs/<id>/images` on the computer, `/api/cam/<token>/images` on a phone.
 */
export async function uploadImage(
  endpoint: string,
  image: PreparedImage,
  strokes?: string,
): Promise<ImageValue> {
  const target = await api<{ blob: string; uploadUrl: string }>(endpoint, {
    body: { contentType: image.type },
  });
  await putBlob(target.uploadUrl, image.blob, image.type);
  let strokesBlob: string | null = null;
  if (strokes !== undefined) {
    const s = await api<{ blob: string; uploadUrl: string }>(endpoint, {
      body: { contentType: "application/json" },
    });
    await putBlob(
      s.uploadUrl,
      new Blob([strokes], { type: "application/json" }),
      "application/json",
    );
    strokesBlob = s.blob;
  }
  return {
    blob: target.blob,
    content_type: image.type,
    width: image.width,
    height: image.height,
    strokes: strokesBlob,
  };
}
