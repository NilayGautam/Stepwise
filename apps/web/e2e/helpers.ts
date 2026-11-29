import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, type Page } from "@playwright/test";

const manuals = path.resolve(import.meta.dirname, "../../../fixtures/manuals");

/**
 * A copy of a fixture manual with unique bytes, so it gets a new content hash and is processed
 * fresh instead of reusing a template from an earlier run. Trailing bytes after a DOCX's zip
 * directory or a PDF's %%EOF are ignored by every reader.
 */
export function uniqueManual(name: string): string {
  if (process.env.E2E_DEV_MODEL !== "1" && process.env.E2E_ALLOW_PAID_MODEL !== "1") {
    throw new Error(
      "This test uploads a new manual, and the engine is running a real model, so it would " +
        "spend real credit. Run the stack with the development model, or set " +
        "E2E_ALLOW_PAID_MODEL=1 to allow it.",
    );
  }
  // A directory per call: parallel workers must never share (or overwrite) a manual.
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const dir = path.resolve("test-results/manuals", nonce);
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  const marker = Buffer.from(`\n% e2e ${nonce}\n`);
  writeFileSync(target, Buffer.concat([readFileSync(path.join(manuals, name)), marker]));
  return target;
}

export const shots = "test-results/shots";

export async function signUpAndVerify(page: Page, name: string): Promise<string> {
  const email = `e2e-${Date.now()}-${Math.round(Math.random() * 1e6)}@example.test`;
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct horse battery");
  // Turnstile's test key passes without interaction; wait for it to produce a token.
  await page.waitForFunction(() => {
    const input = document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]');
    return Boolean(input?.value);
  });
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/check-email/);

  let link = "";
  await expect
    .poll(async () => {
      const res = await page.request.get(`/api/dev/mailbox?to=${encodeURIComponent(email)}`);
      const data = (await res.json()) as { emails: { text: string }[] };
      link = /https?:\/\/\S+/.exec(data.emails[0]?.text ?? "")?.[0] ?? "";
      return link;
    })
    .not.toBe("");
  await page.goto(link);
  await expect(page).toHaveURL(/\/locker/);
  return email;
}

/** Fill every visible input on the current step with a plausible value. */
export async function fillStep(page: Page) {
  const card = page.locator("article");
  for (const input of await card.locator("input:not([type=file]):not([disabled])").all()) {
    if (!(await input.isVisible())) continue;
    const mode = await input.getAttribute("inputmode");
    if ((await input.inputValue()) !== "") continue;
    await input.fill(mode === "decimal" ? "12.5" : "Sample answer");
  }
  for (const area of await card.locator("textarea:not([disabled])").all()) {
    if ((await area.inputValue()) === "") {
      await area.fill(
        "The indicator changes color at the equivalence point, so it belongs in the flask.",
      );
    }
  }
  const radios = card.getByRole("radiogroup");
  for (const group of await radios.all()) {
    const first = group.getByRole("radio").first();
    if ((await first.getAttribute("aria-checked")) !== "true") await first.click();
  }
}

/**
 * Wait until React has hydrated every input on the page. A screenshot hides the caret by setting
 * an inline style on inputs, and if that lands before hydration React reports a mismatch.
 */
export async function waitForHydration(page: Page) {
  await page.waitForFunction(() =>
    // Hidden inputs are skipped: third-party widgets (Turnstile) add ones React never owns.
    [...document.querySelectorAll("input:not([type=hidden]), textarea")].every((el) =>
      Object.keys(el).some((key) => key.startsWith("__reactFiber$")),
    ),
  );
}

/**
 * A screenshot that never races hydration (see waitForHydration). Every spec takes its
 * screenshots through this, so a shot right after a navigation can't log a mismatch.
 */
export async function screenshot(page: Page, options: Parameters<Page["screenshot"]>[0]) {
  await waitForHydration(page);
  return page.screenshot(options);
}
