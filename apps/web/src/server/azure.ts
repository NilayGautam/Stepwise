import "server-only";

import { fromBase64, hmacSha256, toBase64 } from "./crypto";
import { env } from "./env";

/**
 * Azure Blob Storage and Queue access through service SAS tokens, signed with WebCrypto.
 * This avoids Node-only SDKs so the same code runs on Cloudflare Workers.
 */

const SAS_VERSION = "2023-11-03";

type BlobPermission = "r" | "c" | "d" | "l";

function iso(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function isHttps(endpoint: string): boolean {
  return endpoint.startsWith("https://");
}

async function signBlobSas(options: {
  resource: "b" | "c";
  blobPath?: string;
  permissions: BlobPermission;
  expiresInSeconds: number;
  contentDisposition?: string;
  contentType?: string;
}): Promise<string> {
  const e = env();
  const start = iso(new Date(Date.now() - 5 * 60_000));
  const expiry = iso(new Date(Date.now() + options.expiresInSeconds * 1000));
  const resource =
    options.resource === "b"
      ? `/blob/${e.AZURE_STORAGE_ACCOUNT}/${e.AZURE_BLOB_CONTAINER}/${options.blobPath ?? ""}`
      : `/blob/${e.AZURE_STORAGE_ACCOUNT}/${e.AZURE_BLOB_CONTAINER}`;
  const protocol = isHttps(e.AZURE_BLOB_ENDPOINT) ? "https" : "https,http";
  const stringToSign = [
    options.permissions,
    start,
    expiry,
    resource,
    "", // signed identifier
    "", // signed IP
    protocol,
    SAS_VERSION,
    options.resource,
    "", // snapshot time
    "", // encryption scope
    "", // cache-control
    options.contentDisposition ?? "",
    "", // content-encoding
    "", // content-language
    options.contentType ?? "",
  ].join("\n");
  const signature = toBase64(await hmacSha256(fromBase64(e.AZURE_STORAGE_KEY), stringToSign));
  const params = new URLSearchParams({
    sv: SAS_VERSION,
    st: start,
    se: expiry,
    sr: options.resource,
    sp: options.permissions,
    spr: protocol,
    sig: signature,
  });
  if (options.contentDisposition) params.set("rscd", options.contentDisposition);
  if (options.contentType) params.set("rsct", options.contentType);
  return params.toString();
}

function blobUrl(path: string): string {
  const e = env();
  return `${e.AZURE_BLOB_ENDPOINT.replace(/\/$/, "")}/${e.AZURE_BLOB_CONTAINER}/${encodePath(path)}`;
}

/** A short-lived URL the browser can PUT one new file to. Create-only: it cannot overwrite. */
export async function uploadUrl(path: string): Promise<string> {
  const sas = await signBlobSas({
    resource: "b",
    blobPath: path,
    permissions: "c",
    expiresInSeconds: 15 * 60,
  });
  return `${blobUrl(path)}?${sas}`;
}

/** A short-lived read URL that downloads under ``fileName``. */
export async function downloadUrl(path: string, fileName: string, contentType: string) {
  const safe = fileName.replace(/["\\\r\n]/g, "_");
  const sas = await signBlobSas({
    resource: "b",
    blobPath: path,
    permissions: "r",
    expiresInSeconds: 10 * 60,
    contentDisposition: `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    contentType,
  });
  return `${blobUrl(path)}?${sas}`;
}

/** A short-lived inline read URL (for showing uploaded images). */
export async function viewUrl(path: string): Promise<string> {
  const sas = await signBlobSas({
    resource: "b",
    blobPath: path,
    permissions: "r",
    expiresInSeconds: 10 * 60,
  });
  return `${blobUrl(path)}?${sas}`;
}

export class BlobNotFoundError extends Error {}

export async function readBlob(path: string): Promise<ArrayBuffer> {
  const sas = await signBlobSas({
    resource: "b",
    blobPath: path,
    permissions: "r",
    expiresInSeconds: 120,
  });
  const res = await fetch(`${blobUrl(path)}?${sas}`);
  if (res.status === 404) throw new BlobNotFoundError(path);
  if (!res.ok) throw new Error(`blob read failed: ${res.status}`);
  return res.arrayBuffer();
}

export async function blobProperties(path: string): Promise<{ size: number; type: string } | null> {
  const sas = await signBlobSas({
    resource: "b",
    blobPath: path,
    permissions: "r",
    expiresInSeconds: 120,
  });
  const res = await fetch(`${blobUrl(path)}?${sas}`, { method: "HEAD" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`blob head failed: ${res.status}`);
  return {
    size: Number(res.headers.get("content-length") ?? "0"),
    type: res.headers.get("content-type") ?? "application/octet-stream",
  };
}

export async function deleteBlob(path: string): Promise<void> {
  const sas = await signBlobSas({
    resource: "b",
    blobPath: path,
    permissions: "d",
    expiresInSeconds: 120,
  });
  const res = await fetch(`${blobUrl(path)}?${sas}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(`blob delete failed: ${res.status}`);
}

/** Delete every blob under a prefix (for purging a lab or an account). */
export async function deletePrefix(prefix: string): Promise<number> {
  const e = env();
  const sas = await signBlobSas({ resource: "c", permissions: "l", expiresInSeconds: 300 });
  const base = `${e.AZURE_BLOB_ENDPOINT.replace(/\/$/, "")}/${e.AZURE_BLOB_CONTAINER}`;
  let marker = "";
  let deleted = 0;
  do {
    const query = new URLSearchParams({ restype: "container", comp: "list", prefix });
    if (marker) query.set("marker", marker);
    const res = await fetch(`${base}?${query.toString()}&${sas}`);
    if (!res.ok) throw new Error(`blob list failed: ${res.status}`);
    const xml = await res.text();
    const names = [...xml.matchAll(/<Name>([^<]+)<\/Name>/g)].map((m) => decodeXml(m[1] ?? ""));
    for (const name of names) {
      await deleteBlob(name);
      deleted++;
    }
    marker = decodeXml(/<NextMarker>([^<]*)<\/NextMarker>/.exec(xml)?.[1] ?? "");
  } while (marker);
  return deleted;
}

function decodeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

async function signQueueSas(): Promise<string> {
  const e = env();
  const start = iso(new Date(Date.now() - 5 * 60_000));
  const expiry = iso(new Date(Date.now() + 120_000));
  const protocol = isHttps(e.AZURE_QUEUE_ENDPOINT) ? "https" : "https,http";
  const stringToSign = [
    "a",
    start,
    expiry,
    `/queue/${e.AZURE_STORAGE_ACCOUNT}/${e.AZURE_QUEUE_NAME}`,
    "",
    "",
    protocol,
    SAS_VERSION,
  ].join("\n");
  const signature = toBase64(await hmacSha256(fromBase64(e.AZURE_STORAGE_KEY), stringToSign));
  return new URLSearchParams({
    sv: SAS_VERSION,
    st: start,
    se: expiry,
    sp: "a",
    spr: protocol,
    sig: signature,
  }).toString();
}

/** Enqueue a JSON message (base64-encoded, matching the engine worker's decode policy). */
export async function enqueue(message: unknown): Promise<void> {
  const e = env();
  const text = toBase64(new TextEncoder().encode(JSON.stringify(message)));
  const url = `${e.AZURE_QUEUE_ENDPOINT.replace(/\/$/, "")}/${e.AZURE_QUEUE_NAME}/messages?${await signQueueSas()}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/xml" },
    body: `<QueueMessage><MessageText>${text}</MessageText></QueueMessage>`,
  });
  if (!res.ok) throw new Error(`enqueue failed: ${res.status} ${await res.text()}`);
}
