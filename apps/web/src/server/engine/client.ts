import "server-only";

import type {
  CostEstimateRequest,
  CostEstimateResponse,
  KeyValidationRequest,
  KeyValidationResponse,
  RenderRequest,
  RenderResponse,
} from "@stepwise/schema";

import { env } from "../env";
import { SIGNATURE_HEADER, sign } from "./signing";

export class EngineError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, payload: unknown, timeoutMs: number): Promise<T> {
  const e = env();
  const body = JSON.stringify(payload);
  const res = await fetch(`${e.ENGINE_URL.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [SIGNATURE_HEADER]: await sign(e.ENGINE_SHARED_SECRET, body),
    },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new EngineError(
      `engine ${path} failed: ${res.status} ${detail.slice(0, 200)}`,
      res.status,
    );
  }
  return (await res.json()) as T;
}

export function renderLab(request: RenderRequest): Promise<RenderResponse> {
  return call("/v1/render", request, 180_000);
}

export function validateKey(request: KeyValidationRequest): Promise<KeyValidationResponse> {
  return call("/v1/keys/validate", request, 30_000);
}

export function estimateCost(request: CostEstimateRequest): Promise<CostEstimateResponse> {
  return call("/v1/estimate", request, 60_000);
}
