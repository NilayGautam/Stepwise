import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { devices, expect, test, type Page } from "@playwright/test";

import { screenshot, shots, signUpAndVerify, uniqueManual } from "./helpers";

/** A small solid-color PNG, so the test needs no image fixture. */
function png(width: number, height: number, rgb: [number, number, number]): string {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(width).fill(rgb).flat())]);
  const data = deflateSync(Buffer.concat(Array(height).fill(row) as Buffer[]));
  const file = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", data),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  const dir = path.resolve("test-results/images");
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `photo-${rgb.join("-")}.png`);
  writeFileSync(target, file);
  return target;
}

/** Open a step by making it the lab's current step (as the runner does) and reloading. */
async function openStep(page: Page, labId: string, stepId: string) {
  const res = await page.request.patch(`/api/labs/${labId}`, { data: { currentStepId: stepId } });
  expect(res.ok()).toBe(true);
  await page.reload();
  await expect(page.locator("article h1")).toBeVisible();
}

type Lab = {
  template: {
    sections: {
      steps: { id: string; field_ids: string[] }[];
      fields: { id: string; type: string }[];
    }[];
  };
};

test("a phone joins a lab by QR code and sends a photo into the step", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "The computer side runs on a desktop.");
  const shot = (p: Page, name: string) =>
    screenshot(p, { path: `${shots}/phone-${name}.png`, fullPage: true, animations: "disabled" });

  await signUpAndVerify(page, "Sam Rivera");
  await page.getByRole("button", { name: "New lab" }).last().click();
  // E2E_PHONE_MANUAL reuses an already prepared manual against a stack with a real model.
  await page
    .locator('input[type="file"]')
    .setInputFiles(process.env.E2E_PHONE_MANUAL ?? uniqueManual("physics-pendulum.pdf"));
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value),
  );
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: /Start preparing|Open lab/ }).click();
  await expect(page).toHaveURL(/\/labs\/lab_/);
  await expect(page.locator("article h1")).toBeVisible({ timeout: 90_000 });
  const labId = /\/labs\/(lab_\w+)/.exec(page.url())?.[1] ?? "";
  const lab = (await (await page.request.get(`/api/labs/${labId}`)).json()) as Lab;
  const images = new Set(
    lab.template.sections.flatMap((s) =>
      s.fields.filter((f) => f.type === "image").map((f) => f.id),
    ),
  );
  const steps = lab.template.sections.flatMap((s) => s.steps);
  const imageStep = steps.find((s) => s.field_ids.some((id) => images.has(id)));
  const otherStep = steps.find((s) => !s.field_ids.some((id) => images.has(id)));
  if (!imageStep || !otherStep)
    throw new Error("The manual needs a picture step and another step.");
  await openStep(page, labId, imageStep.id);
  const label = (await page.locator("[data-field] label").first().textContent())?.trim() ?? "";

  // The computer shows a QR code for a one-lab link.
  const created = page.waitForResponse(
    (r) => r.url().endsWith("/phone") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Use my phone's camera" }).click();
  const { path: camPath } = (await (await created).json()) as { path: string };
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  await shot(page, "01-computer-qr");

  // The phone opens it without signing in.
  const phoneContext = await browser.newContext({ ...devices["iPhone 13"] });
  const phone = await phoneContext.newPage();
  await phone.goto(camPath);
  await expect(phone.getByText("Photo for")).toBeVisible();
  await expect(phone.getByRole("heading", { name: new RegExp(label.slice(0, 20)) })).toBeVisible();
  await shot(phone, "02-phone-image-step");

  // The computer sees it connect.
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: /connected\. Phone options/ })).toBeVisible();
  await expect(page.getByText("Take it on your phone")).toBeVisible();

  // A photo from the phone appears on the computer.
  await phone.locator('input[type="file"][capture]').setInputFiles(png(64, 48, [31, 63, 207]));
  await expect(phone.getByText("Sent to your computer")).toBeVisible();
  await shot(phone, "03-phone-sent");
  await expect(page.getByText(/^From your phone/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("img", { name: /Your image for/ })).toBeVisible();
  await shot(page, "04-computer-received");

  // The photo is saved in the lab, not only shown.
  await page.reload();
  await expect(page.getByRole("img", { name: /Your image for/ })).toBeVisible();

  // Off a picture step the phone waits.
  await openStep(page, labId, otherStep.id);
  await expect(phone.getByText("When a step needs a picture, it shows up here.")).toBeVisible({
    timeout: 15_000,
  });
  await shot(phone, "05-phone-waiting");
  await openStep(page, labId, imageStep.id);

  // A second phone scanning the same code takes over; the first one ends.
  const otherContext = await browser.newContext({ ...devices["Pixel 7"] });
  const other = await otherContext.newPage();
  await other.goto(camPath);
  await expect(other.getByText("Photo for")).toBeVisible();
  await expect(phone.getByText("This phone is no longer connected")).toBeVisible({
    timeout: 15_000,
  });
  await shot(phone, "06-phone-ended");
  // Reloading doesn't let the first phone back in.
  await phone.reload();
  await expect(phone.getByText("This phone is no longer connected")).toBeVisible();

  // Disconnect from the computer ends the link.
  await page.getByRole("button", { name: /connected\. Phone options/ }).click();
  await shot(page, "07-computer-menu");
  await page.getByRole("menuitem", { name: "Disconnect phone" }).click();
  await expect(page.getByRole("button", { name: /connected\. Phone options/ })).toBeHidden();
  await expect(other.getByText("This phone is no longer connected")).toBeVisible({
    timeout: 15_000,
  });

  // The link can't be used to upload after it ends.
  const res = await other.request.post(`/api/cam/${camPath.split("/").pop()}/images`, {
    data: { contentType: "image/png" },
  });
  expect(res.status()).toBe(410);

  await phoneContext.close();
  await otherContext.close();
});
