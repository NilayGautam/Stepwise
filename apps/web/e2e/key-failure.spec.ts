import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { signUpAndVerify } from "./helpers";

/**
 * A manual the development model refuses as if the hosted API key had been rejected
 * (services/engine/src/stepwise_engine/llm/dev_fake.py, REJECT_KEY_MARKER). Made per run, so
 * its content hash is new. Only the development model knows the phrase, so this test never
 * runs against a real model.
 */
async function rejectedKeyManual(page: Page): Promise<string> {
  const dir = path.resolve("test-results/manuals", `${Date.now()}-key`);
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, "lab-5-density.pdf");
  const html = `<h1>Lab 5: Density</h1><p>STEPWISE DEV REJECT THE KEY ${Date.now()}</p>
    <p>Measure the mass of the block.</p><p>Mass (g): ________</p>`;
  const maker = await page.context().newPage();
  await maker.setContent(html);
  await maker.pdf({ path: target, format: "Letter" });
  await maker.close();
  return target;
}

test("a hosted key failure doesn't use a free lab, blame the student, or duplicate the lab", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Covers server behavior; one browser is enough.");
  test.skip(process.env.E2E_DEV_MODEL !== "1", "Needs the engine's development model.");
  await signUpAndVerify(page, "Kofi Boateng");
  const file = await rejectedKeyManual(page);
  const failed = page.getByText("Stepwise couldn't finish preparing this manual");
  const used = async () =>
    ((await (await page.request.get("/api/me/allowance")).json()) as { used: number }).used;

  const upload = async () => {
    await page.goto("/locker");
    await page.getByRole("button", { name: "New lab" }).last().click();
    await page.locator('input[type="file"]').setInputFiles(file);
    await page.waitForFunction(() =>
      Boolean(
        document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value,
      ),
    );
    await page.getByRole("button", { name: "Upload" }).click();
    await page.getByRole("button", { name: "Start preparing" }).click();
    await expect(page).toHaveURL(/\/labs\/lab_/);
    await expect(failed).toBeVisible({ timeout: 90_000 });
  };

  // On the free allowance, Stepwise's own key failing is Stepwise's problem.
  await upload();
  await expect(page.getByText("Stepwise's free processing isn't working right now.")).toBeVisible();
  await expect(page.getByText(/API key was rejected/)).toBeHidden();
  await expect(page.getByRole("link", { name: "Check my API key" })).toBeHidden();
  expect(await used()).toBe(0);

  // Trying again retries on the free allowance (no key needed) and still uses no free lab.
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Trying again.")).toBeVisible();
  // The old message is still on screen at first; wait for the retry itself to fail, then for
  // the page to show it (it must not stay on "Reading your manual").
  const labId = /\/labs\/(lab_\w+)/.exec(page.url())?.[1] ?? "";
  const status = async () =>
    ((await (await page.request.get(`/api/labs/${labId}`)).json()) as { status: string }).status;
  await expect.poll(status, { timeout: 90_000 }).toBe("failed");
  await expect(failed).toBeVisible({ timeout: 15_000 });
  expect(await used()).toBe(0);

  // Uploading the same manual again reopens that lab instead of adding a second one.
  const labUrl = page.url();
  await upload();
  expect(page.url()).toBe(labUrl);
  const locker = (await (await page.request.get("/api/locker")).json()) as { labs: unknown[] };
  expect(locker.labs).toHaveLength(1);
});
