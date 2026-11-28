/**
 * Tests that upload a new manual make the engine process it. Against a stack with a real
 * model that spends real credit, so those uploads are refused unless the engine runs its
 * development model or E2E_ALLOW_PAID_MODEL=1 is set (see helpers.ts, uniqueManual).
 */
export default async function globalSetup() {
  const url = process.env.E2E_ENGINE_URL ?? "http://127.0.0.1:8787/healthz";
  try {
    const health = (await (await fetch(url)).json()) as { model?: string };
    process.env.E2E_DEV_MODEL = health.model === "dev" ? "1" : "0";
  } catch {
    process.env.E2E_DEV_MODEL = "0";
  }
}
