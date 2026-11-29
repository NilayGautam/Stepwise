import { expect, test } from "@playwright/test";

import { fillStep, screenshot, shots, signUpAndVerify, uniqueManual } from "./helpers";

test("a student uploads a manual, works through it, and downloads the filled original", async ({
  page,
}, testInfo) => {
  const project = testInfo.project.name;
  const problems: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning")
      problems.push(`${msg.type()}: ${msg.text()}`);
  });
  page.on("pageerror", (err) => problems.push(`pageerror: ${err.message}`));
  const shot = (name: string) =>
    screenshot(page, {
      path: `${shots}/${project}-${name}.png`,
      fullPage: true,
      animations: "disabled",
    });

  await page.goto("/");
  await shot("01-landing");

  await signUpAndVerify(page, "Jordan Lee");
  await expect(page.getByRole("heading", { name: "Lab Locker", exact: true })).toBeVisible();
  await shot("02-locker-empty");

  // Organize: a folder for the class.
  await page.getByRole("button", { name: "New folder" }).first().click();
  await page.getByLabel("Folder name").fill("Chemistry 101");
  await page.getByRole("button", { name: "Create folder" }).click();
  await page
    .getByRole("link", { name: /Chemistry 101/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Chemistry 101", exact: true })).toBeVisible();

  // New lab: upload the manual.
  await page.getByRole("button", { name: "New lab" }).last().click();
  await page.locator('input[type="file"]').setInputFiles(uniqueManual("chem-titration.docx"));
  await expect(page.getByLabel("Lab name")).toHaveValue("chem titration");
  await page.getByLabel("Lab name").fill("Lab 4: Titration");
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await shot("03-new-lab");
  await page.getByRole("button", { name: "Upload" }).click();

  // Choose how to prepare it: the free allowance.
  await expect(page.getByText("Prepare your lab")).toBeVisible();
  await expect(page.getByRole("radio", { name: /Use a free lab/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await shot("04-choose");
  await page.getByRole("button", { name: "Start preparing" }).click();

  // Runner: steps arrive progressively; work through all of them.
  await expect(page).toHaveURL(/\/labs\/lab_/);
  await expect(page.locator("article h1")).toBeVisible({ timeout: 60_000 });
  await shot("05-first-step");

  let capturedInputs = false;
  let capturedSafety = false;
  for (let i = 0; i < 60; i++) {
    if (await page.getByText("That's every step").isVisible()) break;
    if (await page.getByText("You're caught up").isVisible()) {
      // Progressive processing: new sections arrive and the runner moves on to them by itself.
      await expect(page.getByText("You're caught up")).toBeHidden({ timeout: 60_000 });
      continue;
    }
    if (!capturedSafety && (await page.getByLabel("Safety").isVisible())) {
      capturedSafety = true;
      await shot("06c-step-safety");
    }
    await fillStep(page);
    const hasFields = (await page.locator("article input, article textarea").count()) > 0;
    if (!capturedInputs && hasFields) {
      // The first step with answers, filled in but not yet saved, then its source passage.
      capturedInputs = true;
      await shot("06-step-with-inputs");
      await page.getByRole("button", { name: "View in manual" }).click();
      await shot("06b-step-source");
    }
    await page
      .getByRole("button", { name: /continue|next step|Done/ })
      .last()
      .click();
  }
  await expect(page.getByText("That's every step")).toBeVisible();
  expect(capturedSafety).toBe(true);
  await shot("07-all-done");

  // Finish: write everything into the original, with a PDF copy.
  await page.getByRole("button", { name: "Finish" }).last().click();
  await expect(page).toHaveURL(/\/finish$/);
  await expect(page.getByText("Every answer is filled in")).toBeVisible();
  await page.getByText("Also make a PDF copy").click();
  await shot("08-finish");
  await page.getByRole("button", { name: /Finish and create file/ }).click();
  await expect(page.getByRole("heading", { name: "Ready to hand in" })).toBeVisible({
    timeout: 120_000,
  });
  await shot("09-downloads");

  const docx = page.getByRole("link", { name: /chem-titration\.docx/ });
  const response = await page.request.get((await docx.getAttribute("href")) ?? "", {
    maxRedirects: 5,
  });
  expect(response.ok()).toBe(true);
  expect((await response.body()).byteLength).toBeGreaterThan(10_000);
  await expect(page.getByRole("link", { name: /chem-titration\.pdf/ })).toBeVisible();

  // Back in the locker, the lab shows as finished.
  await page.goto("/locker");
  await page
    .getByRole("link", { name: /Chemistry 101/ })
    .first()
    .click();
  await expect(page.getByText("Finished")).toBeVisible();
  await shot("10-locker-finished");

  // A clean console is part of done: no errors or warnings anywhere in the journey.
  expect(problems).toEqual([]);
});

test("a manual someone already prepared is ready instantly and free", async ({ browser }) => {
  const manual = uniqueManual("physics-pendulum.pdf");

  async function uploadAs(name: string) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signUpAndVerify(page, name);
    await page.getByRole("button", { name: "New lab" }).last().click();
    await page.locator('input[type="file"]').setInputFiles(manual);
    await page.waitForFunction(() =>
      Boolean(
        document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value,
      ),
    );
    await page.getByRole("button", { name: "Upload" }).click();
    return { context, page };
  }

  const first = await uploadAs("Avery Chen");
  await first.page.getByRole("button", { name: "Start preparing" }).click();
  await expect(first.page.locator("article h1")).toBeVisible({ timeout: 60_000 });

  const second = await uploadAs("Sam Rivera");
  await expect(second.page.getByRole("heading", { name: "Ready to go" })).toBeVisible();
  await expect(second.page.getByText(/doesn't use any of your free labs/)).toBeVisible();
  await second.page.getByRole("button", { name: "Open lab" }).click();
  await expect(second.page.locator("article h1")).toBeVisible();
  const allowance = (await (await second.page.request.get("/api/me/allowance")).json()) as {
    remaining: number;
  };
  expect(allowance.remaining).toBe(3);

  await first.context.close();
  await second.context.close();
});
