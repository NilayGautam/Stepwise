import { config } from "dotenv";
import { expect, test } from "@playwright/test";

import { signUpAndVerify, uniqueManual } from "./helpers";

config({ path: ".env.local", quiet: true });

test("a due date shows on the lab and sends one reminder the day before", async ({
  page,
}, testInfo) => {
  const project = testInfo.project.name;
  const email = await signUpAndVerify(page, "Ama Mensah");
  await page.getByRole("button", { name: "New lab" }).last().click();
  await page.locator('input[type="file"]').setInputFiles(uniqueManual("physics-pendulum.pdf"));
  await page.getByLabel("Lab name").fill("Lab 2: Pendulum");
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Later" }).click();

  // Due tomorrow at 9:00 AM, local time.
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;
  await page.getByRole("button", { name: "Actions for Lab 2: Pendulum" }).click();
  await page.getByRole("menuitem", { name: "Set due date…" }).click();
  await page.getByLabel("Date", { exact: true }).fill(date);
  await page.getByLabel("Time", { exact: true }).fill("09:00");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Due tomorrow, 9:00 AM")).toBeVisible();
  await page.screenshot({
    path: `test-results/shots/${project}-due-card.png`,
    animations: "disabled",
  });

  // The half-hourly job sends one reminder for it, and not a second.
  const cron = async () => {
    const res = await page.request.post("/api/cron/reminders", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET ?? ""}` },
    });
    expect(res.ok()).toBe(true);
  };
  await cron();
  await cron();
  const res = await page.request.get(`/api/dev/mailbox?to=${encodeURIComponent(email)}`);
  const { emails } = (await res.json()) as { emails: { subject: string; text: string }[] };
  const reminders = emails.filter((e) => e.subject.startsWith("Lab 2: Pendulum is due"));
  expect(reminders).toHaveLength(1);
  expect(reminders[0]?.subject).toMatch(/is due tomorrow at 9:00 AM$/);

  // Without the cron secret, nothing runs.
  const refused = await page.request.post("/api/cron/reminders");
  expect(refused.status()).toBe(401);

  // Removing the due date clears the badge.
  await page.getByRole("button", { name: "Actions for Lab 2: Pendulum" }).click();
  await page.getByRole("menuitem", { name: "Change due date…" }).click();
  await page.getByRole("button", { name: "Remove due date" }).click();
  await expect(page.getByText(/Due tomorrow/)).toBeHidden();
});
