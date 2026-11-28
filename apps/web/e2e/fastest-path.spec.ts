import { expect, test } from "@playwright/test";

import { fillStep, shots, signUpAndVerify, uniqueManual } from "./helpers";

test("a wait step runs a timer you can work alongside", async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  await page.clock.install();
  await signUpAndVerify(page, "Noor Haddad");

  await page.getByRole("button", { name: "New lab" }).last().click();
  await page.locator('input[type="file"]').setInputFiles(uniqueManual("chem-titration.docx"));
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Start preparing" }).click();
  await expect(page.locator("article h1")).toBeVisible({ timeout: 60_000 });

  // The whole lab's time left shows in the header once every section is ready (on wider
  // screens; phones keep the header to the step count).
  if (project === "desktop") {
    await expect(page.getByText(/about \d+ (min|h) left/).first()).toBeVisible({
      timeout: 60_000,
    });
  }

  // Jump to the manual's 5-minute wait.
  const overview = testInfo.project.name === "mobile";
  if (overview) await page.getByRole("button", { name: "Show all steps" }).click();
  await page
    .getByRole("button", { name: /Let the flask stand for 5 minutes/ })
    .first()
    .click();
  await expect(page.getByRole("timer")).toHaveText("5:00");

  await page.getByRole("button", { name: "Start the 5-minute timer" }).click();
  await page.clock.fastForward(61_000);
  await expect(page.getByRole("timer")).toHaveText(/3:5\d/);
  await expect(page.getByRole("heading", { name: "While you wait" })).toBeVisible();
  await page.screenshot({ path: `${shots}/${project}-wait-01-timer.png`, animations: "disabled" });

  // Work on something else during the wait; the timer stays visible.
  await page
    .getByRole("region", { name: "Timer" })
    .getByRole("button", { name: /Read this section/ })
    .click();
  const bar = page.getByRole("button", { name: /Go to timer/ });
  await expect(bar).toBeVisible();
  await page.clock.fastForward(4 * 60_000);
  await expect(bar).toContainText("Time's up");
  await page.screenshot({ path: `${shots}/${project}-wait-02-bar.png`, animations: "disabled" });

  // Back to the timer, which reports it's done and survives a reload.
  await bar.click();
  await page.clock.runFor(1_000); // past the debounce that saves which step is open
  await expect(page.getByRole("timer")).toHaveText("Time's up");
  // Reload only once the server has the timer's step as the open one. (Waiting for any save
  // could match an earlier one for another step, and the reload would open there.)
  const labId = /\/labs\/(lab_\w+)/.exec(page.url())?.[1] ?? "";
  await expect
    .poll(async () => {
      const lab = (await (await page.request.get(`/api/labs/${labId}`)).json()) as {
        currentStepId: string | null;
        template: { sections: { steps: { id: string; title: string }[] }[] };
      };
      const wait = lab.template.sections
        .flatMap((s) => s.steps)
        .find((s) => s.title.includes("Let the flask stand"));
      return lab.currentStepId !== null && lab.currentStepId === wait?.id;
    })
    .toBe(true);
  await page.reload();
  await page.clock.runFor(500);
  await expect(page.getByRole("timer")).toHaveText("Time's up");
});

test("answers typed offline are kept and sent when the connection returns", async ({
  page,
  context,
}, testInfo) => {
  const project = testInfo.project.name;
  await signUpAndVerify(page, "Ines Duarte");
  await page.getByRole("button", { name: "New lab" }).last().click();
  await page.locator('input[type="file"]').setInputFiles(uniqueManual("chem-titration.docx"));
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Start preparing" }).click();
  await expect(page.locator("article h1")).toHaveText("Fill in: Name", { timeout: 60_000 });
  const labUrl = page.url();
  const labId = labUrl.split("/labs/")[1] ?? "";

  // The lab Wi-Fi drops mid-step.
  await context.setOffline(true);
  await page.getByLabel("Name").fill("Ines Duarte");
  await expect(page.getByText(/^Offline/)).toBeVisible();
  await page.screenshot({ path: `${shots}/${project}-offline-01.png`, animations: "disabled" });

  // The tab is closed before the connection comes back.
  await page.close();
  await context.setOffline(false);

  // Reopening the lab shows the answer and sends it.
  const again = await context.newPage();
  await again.goto(labUrl);
  await expect(again.getByLabel("Name")).toHaveValue("Ines Duarte");
  await expect
    .poll(async () => {
      const res = await again.request.get(`/api/labs/${labId}`);
      const lab = (await res.json()) as { values: Record<string, { value: unknown }> };
      return Object.values(lab.values).map((v) => v.value);
    })
    .toContain("Ines Duarte");
});

test("a Word table takes extra trials and flags a slipped decimal point", async ({
  page,
}, testInfo) => {
  const project = testInfo.project.name;
  await signUpAndVerify(page, "Theo Lindqvist");
  await page.getByRole("button", { name: "New lab" }).last().click();
  await page.locator('input[type="file"]').setInputFiles(uniqueManual("chem-titration.docx"));
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Start preparing" }).click();
  await expect(page.locator("article h1")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Finish" })).toBeEnabled({ timeout: 60_000 });

  // The data table step.
  if (project === "mobile") await page.getByRole("button", { name: "Show all steps" }).click();
  await page
    .getByRole("button", { name: /data table/i })
    .first()
    .click();
  const table = page.locator("article table");
  await expect(table).toBeVisible();
  const firstColumn = (row: number) => table.locator("tbody tr").nth(row).locator("input").first();
  await firstColumn(0).fill("23.45");
  await firstColumn(1).fill("2345");
  await firstColumn(2).fill("23.60");
  await expect(page.getByText(/About 100x bigger than your other trials/)).toBeVisible();

  // A fourth trial the manual had no row for.
  await page.getByRole("button", { name: "Add a row" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(4);
  await expect(table.locator("tbody tr").nth(3).locator("th")).toHaveText("4");
  await firstColumn(1).fill("23.52");
  await firstColumn(3).fill("23.48");
  await expect(page.getByText(/bigger than your other trials/)).toBeHidden();
  await page.screenshot({
    path: `${shots}/${project}-table-extra-row.png`,
    animations: "disabled",
  });

  // Finish: the Word file is written with the extra row and every answer verifies.
  await page.getByRole("button", { name: "Finish" }).first().click();
  await page.getByRole("button", { name: /Finish and create file/ }).click();
  await expect(page.getByRole("heading", { name: "Ready to hand in" })).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.getByText(/every answer verified/)).toBeVisible();
});

test("a scanned manual is read and filled in like a typed one", async ({ page }) => {
  await signUpAndVerify(page, "Sam Okoro");
  await page.getByRole("button", { name: "New lab" }).last().click();
  await page
    .locator('input[type="file"]')
    .setInputFiles(uniqueManual("physics-pendulum-scanned.pdf"));
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Start preparing" }).click();
  await expect(page.locator("article h1")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("button", { name: "Finish" })).toBeEnabled({ timeout: 90_000 });

  // Answer every step, then finish: the filled scan must verify like any PDF.
  for (let i = 0; i < 40; i++) {
    if (await page.getByText("That's every step").isVisible()) break;
    await fillStep(page);
    await page
      .getByRole("button", { name: /continue|next step|Done/ })
      .last()
      .click();
  }
  await page.getByRole("button", { name: "Finish" }).last().click();
  await page.getByRole("button", { name: /Finish and create file/ }).click();
  await expect(page.getByRole("heading", { name: "Ready to hand in" })).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.getByText(/every answer verified/)).toBeVisible();
});
