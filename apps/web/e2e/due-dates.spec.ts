import { config } from "dotenv";
import { expect, test } from "@playwright/test";

import { screenshot, signUpAndVerify, uniqueManual } from "./helpers";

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

  // Due about 22 hours from now, on the hour, local time: always inside the reminder job's
  // one-day window, whatever time of day the test runs. Depending on the hour that is later
  // today or tomorrow.
  const due = new Date(Date.now() + 22 * 60 * 60 * 1000);
  due.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`;
  const day = due.getDate() === new Date().getDate() ? "today" : "tomorrow";
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(due);
  await page.getByRole("button", { name: "Actions for Lab 2: Pendulum" }).click();
  await page.getByRole("menuitem", { name: "Set due date…" }).click();
  await page.getByLabel("Date", { exact: true }).fill(date);
  await page.getByLabel("Time", { exact: true }).fill(`${pad(due.getHours())}:00`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`Due ${day}, ${time}`)).toBeVisible();
  await screenshot(page, {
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
  expect(reminders[0]?.subject).toBe(`Lab 2: Pendulum is due ${day} at ${time}`);

  // Without the cron secret, nothing runs.
  const refused = await page.request.post("/api/cron/reminders");
  expect(refused.status()).toBe(401);

  // Removing the due date clears the badge.
  await page.getByRole("button", { name: "Actions for Lab 2: Pendulum" }).click();
  await page.getByRole("menuitem", { name: "Change due date…" }).click();
  await page.getByRole("button", { name: "Remove due date" }).click();
  await expect(page.getByText(`Due ${day}, ${time}`)).toBeHidden();
});
