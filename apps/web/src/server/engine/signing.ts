/**
 * HMAC request signing shared with the engine (services/engine/src/stepwise_engine/signing.py).
 * Header: ``X-Stepwise-Signature: t=<unix seconds>,v1=<hex hmac-sha256 of "<t>.<body>">``.
 */
import { hmacSha256, safeEqual, toHex } from "../crypto";

export const SIGNATURE_HEADER = "X-Stepwise-Signature";
const TOLERANCE_SECONDS = 300;

export async function sign(secret: string, body: string, timestamp?: number): Promise<string> {
  const ts = timestamp ?? Math.floor(Date.now() / 1000);
  const mac = toHex(await hmacSha256(secret, `${ts}.${body}`));
  return `t=${ts},v1=${mac}`;
}

export async function verify(
  secret: string,
  body: string,
  header: string | null,
  now?: number,
): Promise<boolean> {
  if (!header) return false;
  const parts = new Map(
    header.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i), p.slice(i + 1)] as const;
    }),
  );
  const ts = Number(parts.get("t"));
  const given = parts.get("v1");
  if (!Number.isFinite(ts) || !given) return false;
  const current = now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(current - ts) > TOLERANCE_SECONDS) return false;
  const expected = toHex(await hmacSha256(secret, `${ts}.${body}`));
  return safeEqual(expected, given);
}
