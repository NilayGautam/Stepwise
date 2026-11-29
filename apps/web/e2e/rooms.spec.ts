import path from "node:path";

import { expect, test } from "@playwright/test";

import { screenshot, shots, signUpAndVerify } from "./helpers";

// The plain fixture: after its first run it is prepared already, so this test costs nothing.
const manual = path.resolve(import.meta.dirname, "../../../fixtures/manuals/chem-titration.docx");

test("a room code opens one lab on a shared computer without signing in", async ({
  browser,
}, testInfo) => {
  const project = testInfo.project.name;
  const owner = await browser.newContext({ ...testInfo.project.use });
  const page = await owner.newPage();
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
  await expect(page.locator("article h1")).toBeVisible({ timeout: 90_000 });
  const labUrl = page.url();

  // The owner makes a room code with a secret question.
  await page.getByRole("button", { name: "Open on another computer" }).click();
  await page.getByLabel("Secret question").fill("Name of my first lab partner?");
  await page.getByRole("dialog").getByLabel("Answer", { exact: true }).fill("Okafor");
  await page.getByRole("button", { name: "Make a room code" }).click();
  const codeText = await page.getByText(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/).textContent();
  const code = codeText ?? "";
  expect(code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  await screenshot(page, { path: `${shots}/${project}-rooms-01-code.png`, animations: "disabled" });
  await page.keyboard.press("Escape");

  // A lab computer: no account. A wrong answer is refused and counted.
  const lab = await browser.newContext({ ...testInfo.project.use });
  const guest = await lab.newPage();
  const problems: string[] = [];
  guest.on("console", (msg) => {
    // The wrong answer (403) and the ended visit (401) are expected responses in this test.
    if (/status of (401|403)/.test(msg.text())) return;
    if (msg.type() === "error" || msg.type() === "warning") problems.push(msg.text());
  });
  await guest.goto("/join");
  await guest.getByLabel("Room code").fill(code.toLowerCase().replace("-", " "));
  await guest.getByRole("button", { name: "Continue" }).click();
  await expect(guest.getByText("Name of my first lab partner?")).toBeVisible();
  await guest.getByLabel("Name of my first lab partner?").fill("Smith");
  await guest.getByRole("button", { name: "Open the lab" }).click();
  await expect(guest.getByText(/4 tries left/)).toBeVisible();
  await guest.getByLabel("Name of my first lab partner?").fill("  okafor ");
  await screenshot(guest, {
    path: `${shots}/${project}-rooms-02-join.png`,
    animations: "disabled",
  });
  await guest.getByRole("button", { name: "Open the lab" }).click();

  // Only that lab opens: the runner, without the Locker or the room controls.
  await expect(guest).toHaveURL(labUrl);
  await expect(guest.locator("article h1")).toBeVisible();
  await expect(guest.getByRole("button", { name: "Done on this computer" })).toBeVisible();
  await expect(guest.getByRole("link", { name: "Back to Lab Locker" })).toHaveCount(0);
  await expect(guest.getByRole("button", { name: "Open on another computer" })).toHaveCount(0);
  await screenshot(guest, {
    path: `${shots}/${project}-rooms-03-guest.png`,
    fullPage: true,
    animations: "disabled",
  });
  expect((await guest.request.get("/api/locker")).status()).toBe(401);
  expect((await guest.request.get("/api/settings/api-key")).status()).toBe(401);

  // The guest's work is saved to the owner's lab.
  await guest.getByRole("button", { name: /Done, next step|Save and continue/ }).click();

  // The owner sees the computer and can sign it out; the guest is sent back to the code page.
  await page.reload();
  await page.getByRole("button", { name: "Open on another computer" }).click();
  await expect(page.getByText(/on (Mac|Windows|Linux|a computer)/)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("None right now.")).toBeVisible();
  // Its next request or page load finds the visit over and returns to the code page. The app may
  // already be redirecting on its own, which aborts this navigation; either way it lands there.
  await guest.goto(labUrl).catch(() => undefined);
  await expect(guest).toHaveURL(/\/join\?expired=1/);
  await expect(guest.getByText(/Your time on this computer ended/)).toBeVisible();

  // Done on this computer: joining again, then leaving, ends the visit.
  await guest.goto("/join");
  await guest.getByLabel("Room code").fill(code);
  await guest.getByRole("button", { name: "Continue" }).click();
  await guest.getByLabel("Name of my first lab partner?").fill("Okafor");
  await guest.getByRole("button", { name: "Open the lab" }).click();
  await expect(guest.getByRole("button", { name: "Done on this computer" })).toBeVisible();
  await guest.getByRole("button", { name: "Done on this computer" }).click();
  await expect(guest).toHaveURL(/\/join/);
  await guest.goto(labUrl);
  await expect(guest).not.toHaveURL(labUrl);

  // The guest's step shows as progress on the owner's Locker card.
  await page.goto("/locker");
  await expect(page.getByText(/1 of \d+ steps/)).toBeVisible();
  await screenshot(page, {
    path: `${shots}/${project}-rooms-05-locker-progress.png`,
    animations: "disabled",
  });

  // Settings lists the open room so it can be closed from there too.
  await page.goto("/settings");
  await expect(page.getByText(code)).toBeVisible();
  await screenshot(page, {
    path: `${shots}/${project}-rooms-04-settings.png`,
    fullPage: true,
    animations: "disabled",
  });

  expect(problems).toEqual([]);
  await owner.close();
  await lab.close();
});

test("a lab computer can be approved from the owner's phone instead", async ({
  browser,
}, testInfo) => {
  const project = testInfo.project.name;
  const owner = await browser.newContext({ ...testInfo.project.use });
  const phone = await owner.newPage();
  await signUpAndVerify(phone, "Priya Nair");
  await phone.getByRole("button", { name: "New lab" }).last().click();
  await phone.locator('input[type="file"]').setInputFiles(manual);
  await phone.getByLabel("Lab name").fill("Lab 4: Titration");
  await phone.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await phone.getByRole("button", { name: "Upload" }).click();
  const open = phone.getByRole("button", { name: "Open lab" });
  const start = phone.getByRole("button", { name: "Start preparing" });
  await expect(open.or(start)).toBeVisible();
  await ((await open.isVisible()) ? open : start).click();
  await expect(phone.locator("article h1")).toBeVisible({ timeout: 90_000 });
  const labUrl = phone.url();

  // The lab computer asks for approval and shows a code.
  const lab = await browser.newContext({ ...testInfo.project.use });
  const computer = await lab.newPage();
  await computer.goto("/join");
  await computer.getByRole("button", { name: "Approve from my phone instead" }).click();
  const shown = computer.getByLabel(/^Code /);
  await expect(shown).toBeVisible();
  const code = (await shown.textContent()) ?? "";
  expect(code).toMatch(/^[2-9A-Z]{6}$/);
  await screenshot(computer, {
    path: `${shots}/${project}-rooms-06-phone-code.png`,
    animations: "disabled",
  });

  // The owner approves it on their phone, choosing the lab.
  await phone.goto(`/approve?code=${code}`);
  await phone.getByRole("button", { name: "Continue" }).click();
  await expect(phone.getByText(/is waiting/)).toBeVisible();
  await phone.getByRole("radio", { name: "Lab 4: Titration" }).check();
  await screenshot(phone, {
    path: `${shots}/${project}-rooms-07-approve.png`,
    animations: "disabled",
  });
  await phone.getByRole("button", { name: "Approve" }).click();
  await expect(phone.getByText("Approved", { exact: true })).toBeVisible();

  // The computer opens that lab, the same limited way a room code does.
  await expect(computer).toHaveURL(labUrl, { timeout: 15_000 });
  await expect(computer.getByRole("button", { name: "Done on this computer" })).toBeVisible();
  await expect(computer.getByRole("link", { name: "Back to Lab Locker" })).toHaveCount(0);

  // A code can only be used once.
  await phone.goto(`/approve?code=${code}`);
  await phone.getByRole("button", { name: "Continue" }).click();
  await expect(phone.getByText(/No computer is waiting with that code/)).toBeVisible();

  // The owner sees the computer and can sign it out.
  await phone.goto(labUrl);
  await phone.getByRole("button", { name: "Open on another computer" }).click();
  await expect(phone.getByText(/Approved from your phone/)).toBeVisible();
  await phone.getByRole("button", { name: "Sign out" }).click();
  await expect(phone.getByText("None right now.")).toBeVisible();
  await computer.goto(labUrl).catch(() => undefined);
  await expect(computer).toHaveURL(/\/join\?expired=1/);

  await owner.close();
  await lab.close();
});
