import { expect, test } from "@playwright/test";

import { signUpAndVerify, uniqueManual } from "./helpers";

/**
 * The service worker only registers in production builds, so this runs against `next start`
 * (E2E_PRODUCTION_URL pointing at it) and is skipped otherwise.
 */
test("a lab opened before still loads with no connection", async ({ browser }, testInfo) => {
  const production = process.env.E2E_PRODUCTION_URL;
  test.skip(!production, "needs a production build: set E2E_PRODUCTION_URL to `next start`");
  // Sign up through the dev server (its test mailbox is off in production builds); the session
  // cookie is per host, so it carries over to the production server on another port.
  const context = await browser.newContext({
    ...testInfo.project.use,
    baseURL: "http://localhost:3100",
  });
  const page = await context.newPage();
  // The lab is created there too: local blob storage only accepts uploads from the dev origin.
  await signUpAndVerify(page, "Kai Moreno");
  await page.getByRole("button", { name: "New lab" }).last().click();
  await page.locator('input[type="file"]').setInputFiles(uniqueManual("chem-titration.docx"));
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Start preparing" }).click();
  await expect(page.locator("article h1")).toHaveText("Fill in: Name", { timeout: 60_000 });
  await page.goto(`${production ?? ""}${new URL(page.url()).pathname}`);
  await expect(page.locator("article h1")).toHaveText("Fill in: Name");

  // Wait until the service worker controls the page, then load once more so it caches it.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
    timeout: 30_000,
  });
  await page.reload();
  await expect(page.locator("article h1")).toHaveText("Fill in: Name");

  // No connection: the lab still opens, and answers go to the outbox.
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("article h1")).toHaveText("Fill in: Name");
  await page.getByLabel("Name").fill("Kai Moreno");
  await expect(page.getByText(/^Offline/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/^Offline/)).toBeHidden({ timeout: 30_000 });
  await context.close();
});
