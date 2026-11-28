import "server-only";

import type { EncryptedKey } from "@stepwise/schema";

import { fromBase64, toBase64 } from "./crypto";
import { env } from "./env";

/**
 * Encrypt a student's API key for the engine: a random AES-256-GCM data key encrypts the API key,
 * and the data key is wrapped with the engine's RSA-OAEP-256 public key. The web app holds only
 * the public key, so it can store and forward the ciphertext but never read the key back.
 */
export async function encryptApiKey(apiKey: string): Promise<EncryptedKey> {
  const e = env();
  const der = pemToDer(e.KEK_PUBLIC_KEY_PEM.replaceAll("\\n", "\n"));
  const publicKey = await crypto.subtle.importKey(
    "spki",
    der,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["wrapKey"],
  );
  const dataKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    dataKey,
    new TextEncoder().encode(apiKey),
  );
  const wrapped = await crypto.subtle.wrapKey("raw", dataKey, publicKey, { name: "RSA-OAEP" });
  return {
    alg: "RSA-OAEP-256+A256GCM",
    kid: e.KEK_ID,
    wrapped_key: toBase64(wrapped),
    iv: toBase64(iv),
    ciphertext: toBase64(ciphertext),
  };
}

/** A short, non-secret hint so students can recognize their key ("sk-ant-...x7Qa"). */
export function keyHint(apiKey: string): string {
  const trimmed = apiKey.trim();
  const prefix = trimmed.slice(0, trimmed.indexOf("-", 3) + 1 || 3);
  return `${prefix}...${trimmed.slice(-4)}`;
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem
    .replace(/-----BEGIN PUBLIC KEY-----/, "")
    .replace(/-----END PUBLIC KEY-----/, "")
    .replace(/\s+/g, "");
  return fromBase64(body);
}
