import { expect, test } from "@playwright/test";

import { shots, signUpAndVerify, uniqueManual, waitForHydration } from "./helpers";

test("organize the locker, recover from trash, find labs, and add an API key", async ({
  page,
}, testInfo) => {
  const shot = (name: string) =>
    page.screenshot({
      path: `${shots}/${testInfo.project.name}-${name}.png`,
      fullPage: true,
      animations: "disabled",
    });
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));

  await signUpAndVerify(page, "Riley Park");

  // Folders, nested.
  for (const name of ["Physics 201", "Biology 110"]) {
    await page.getByRole("button", { name: "New folder" }).first().click();
    await page.getByLabel("Folder name").fill(name);
    await page.getByRole("button", { name: "Create folder" }).click();
    await expect(page.getByRole("link", { name: new RegExp(name) }).first()).toBeVisible();
  }

  // A lab at the root, uploaded but not started yet.
  await page.getByRole("button", { name: "New lab" }).last().click();
  await page.locator('input[type="file"]').setInputFiles(uniqueManual("bio-enzyme-fillable.pdf"));
  await page.getByLabel("Lab name").fill("Enzyme activity");
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByText("Not started")).toBeVisible();
  await shot("11-locker-items");

  // Move it into a folder with the keyboard-friendly dialog.
  await page.getByRole("button", { name: "Actions for Enzyme activity" }).click();
  await page.getByRole("menuitem", { name: "Move to…" }).click();
  await page.getByRole("radio", { name: /Biology 110/ }).click();
  await shot("12-move-dialog");
  await page.getByRole("button", { name: "Move here" }).click();
  await expect(page.getByText("Lab moved")).toBeVisible();
  await expect(page.getByText("Enzyme activity")).toBeHidden();

  // Rename and duplicate inside the folder.
  await page
    .getByRole("link", { name: /Biology 110/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Actions for Enzyme activity" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Lab 6: Enzymes");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Lab 6: Enzymes" })).toBeVisible();

  // Search finds it from anywhere.
  await page.getByRole("combobox", { name: "Search labs and folders" }).fill("enzym");
  await expect(page.getByRole("option", { name: /Lab 6: Enzymes/ })).toBeVisible();
  await shot("13-search");
  await page.keyboard.press("Escape");

  // Trash a folder (with its lab) and restore it.
  await page.goto("/locker");
  await page.getByRole("button", { name: "Actions for Biology 110" }).click();
  await page.getByRole("menuitem", { name: "Move to Trash" }).click();
  await expect(page.getByRole("link", { name: /Biology 110/ })).toHaveCount(0);
  await page.goto("/trash");
  await expect(page.getByText("1 item inside")).toBeVisible();
  await waitForHydration(page);
  await shot("14-trash");
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("Trash is empty")).toBeVisible();
  await page.goto("/locker");
  await expect(page.getByRole("link", { name: /Biology 110/ }).first()).toBeVisible();

  // Settings: add an API key (the dev model accepts any well-formed key).
  await page.goto("/settings");
  await page.getByLabel("API key").fill("sk-ant-not-a-real-key");
  await expect(page.getByText("Anthropic API keys start with sk-ant-.")).toBeHidden();
  await page.getByLabel("API key").fill("sk-ant-api03-e2e-test-key-0000000000000000wxyz");
  await page.getByRole("button", { name: "Check and save" }).click();
  await expect(page.getByRole("main").getByText("sk-ant-...wxyz")).toBeVisible();
  await shot("15-settings");

  // The new-lab flow now offers the key with a cost estimate.
  await page.goto("/locker/");
  await page
    .getByRole("link", { name: /Biology 110/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Lab 6: Enzymes, Not started" }).click();
  await expect(page.getByText(/about \$\d+\.\d\d to \$\d+\.\d\d on your account/)).toBeVisible();
  await shot("16-choose-with-key");

  // Dark mode renders the same screens with the dark palette.
  await page.keyboard.press("Escape");
  const openMenu = page.getByRole("button", { name: "Open menu" });
  if (await openMenu.isVisible()) await openMenu.click();
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: "Dark" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await shot("17-dark-locker");

  expect(problems).toEqual([]);
});
