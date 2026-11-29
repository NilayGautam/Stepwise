import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { screenshot, shots, signUpAndVerify } from "./helpers";

/**
 * "What is this?" (spec/Tech.md): the manual has two outlined frames that ingest can't tell
 * apart, a sketch area and a figure's frame. The student says which is which, and the lab's
 * steps and the filled file follow. The manual is not made unique: a template prepared before
 * is reused, so this never runs a model more than once per manual.
 */
// An 8x8 ballpoint-blue PNG.
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGOQtz+PFTEMLQkAO3tLQUtxmPsAAAAASUVORK5CYII=";

const manual = path.resolve(import.meta.dirname, "../../../fixtures/manuals/chem-flame-tests.pdf");

async function openOverview(page: Page) {
  const steps = page.getByRole("button", { name: "Show all steps" });
  if (await steps.isVisible()) await steps.click();
  return page.getByRole("navigation", { name: "Steps" }).last();
}

test("a student says what unsure spaces are, and the lab follows", async ({ page }, info) => {
  const shot = (name: string) =>
    screenshot(page, {
      path: `${process.env.E2E_SHOTS ?? shots}/${info.project.name}-spots-${name}.png`,
      fullPage: true,
    });

  await signUpAndVerify(page, "Riley Park");
  await page.getByRole("button", { name: "New lab" }).last().click();
  await page.locator('input[type="file"]').setInputFiles(manual);
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await page.getByRole("button", { name: "Upload" }).click();
  const open = page.getByRole("button", { name: "Open lab" });
  const start = page.getByRole("button", { name: "Start preparing" });
  await expect(open.or(start)).toBeVisible();
  await ((await open.isVisible()) ? open : start).click();
  await expect(page).toHaveURL(/\/labs\/lab_/);

  // Opening the lab offers to check the unsure spaces now.
  const prompt = page.getByText(/Stepwise wasn.t sure about 2 spaces in this manual/);
  await expect(prompt).toBeVisible({ timeout: 90_000 });
  await shot("01-prompt");
  await page.getByRole("button", { name: "Check now" }).click();

  // One at a time, each with the page around it.
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("1 of 2")).toBeVisible();
  await expect(
    dialog.getByRole("img", { name: /The manual's page around this space/ }),
  ).toBeVisible();
  await expect(dialog.getByText(/could be a space to draw in, or part of a figure/)).toBeVisible();
  await shot("02-review-sketch");
  await dialog.getByRole("button", { name: /I draw or attach a picture here/ }).click();
  await expect(dialog.getByText("2 of 2")).toBeVisible();
  await shot("03-review-figure");
  await dialog.getByRole("button", { name: /Not something I fill in/ }).click();
  await expect(dialog).toBeHidden();
  await expect(prompt).toBeHidden();

  // The figure's frame is listed as hidden, and its step is gone; this survives a reload.
  await page.reload();
  let overview = await openOverview(page);
  await expect(overview.getByText("Hidden answer spaces")).toBeVisible();
  await shot("04-hidden");
  await expect(page.getByText(/wasn.t sure about/)).toBeHidden();

  // Restore it: Stepwise asks again, on the step itself.
  await overview.getByRole("button", { name: "Restore" }).click();
  await expect(overview.getByText("Hidden answer spaces")).toBeHidden();
  // The step that uses it is flagged in the overview.
  await overview
    .getByRole("button")
    .filter({ has: page.getByLabel("Needs a check") })
    .first()
    .click();
  const question = page.getByRole("region", { name: /^What is this\?/ });
  await expect(question).toBeVisible();
  await expect(question.getByRole("img")).toBeVisible();
  await shot("05-on-step");
  await question.getByRole("button", { name: /Not something I fill in/ }).click();
  await expect(question).toBeHidden();

  // The sketch area: ask again from the field's menu, then answer by attaching a picture.
  overview = await openOverview(page);
  await overview
    .getByRole("button", { name: /Emission spectrum/ })
    .first()
    .click();
  const field = page.locator("[data-field]").first();
  // Keyboard only: Radix menus select the item under the pointer when it is released, and on a
  // slow machine the menu can open under the pointer between press and release.
  await field.getByRole("button", { name: /Change your answer/ }).focus();
  await page.keyboard.press("Enter");
  const again = page.getByRole("menuitem", { name: "Ask me again" });
  await expect(again).toBeVisible();
  await again.focus();
  await page.keyboard.press("Enter");
  await expect(question).toBeVisible();
  await field
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "spectrum.png",
      mimeType: "image/png",
      buffer: Buffer.from(PNG, "base64"),
    });
  await expect(field.getByRole("img", { name: /Your image for/ })).toBeVisible();
  await expect(question).toBeHidden();
  await shot("06-answered-by-picture");

  // Finish lists nothing left to answer.
  overview = await openOverview(page);
  await expect(overview.getByText("Hidden answer spaces")).toBeVisible();
  await page.goto(page.url().replace(/\/?$/, "/finish"));
  await expect(page.getByText(/Stepwise asked about/)).toBeHidden();
  await shot("07-finish");
});
