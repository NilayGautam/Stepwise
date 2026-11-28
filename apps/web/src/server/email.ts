import "server-only";

import { db } from "./db/client";
import { devMailbox } from "./db/schema";
import { newId } from "./crypto";
import { env } from "./env";

type Email = { to: string; subject: string; text: string; html: string };

/** Sends transactional email. In development, emails go to the dev mailbox table instead. */
export async function sendEmail(email: Email): Promise<void> {
  const e = env();
  if (e.EMAIL_MODE === "dev") {
    await db()
      .insert(devMailbox)
      .values({ id: newId("mail"), to: email.to, subject: email.subject, text: email.text });
    console.info(`[dev email] to=${email.to} subject="${email.subject}"\n${email.text}`);
    return;
  }
  if (!e.RESEND_API_KEY) throw new Error("RESEND_API_KEY is required when EMAIL_MODE=resend");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${e.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: e.EMAIL_FROM,
      to: [email.to],
      subject: email.subject,
      text: email.text,
      html: email.html,
    }),
  });
  if (!res.ok) throw new Error(`email send failed: ${res.status}`);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function actionEmail(options: {
  to: string;
  subject: string;
  intro: string;
  action: string;
  url: string;
  outro: string;
}): Email {
  const text = `${options.intro}\n\n${options.action}: ${options.url}\n\n${options.outro}\n\nStepwise`;
  const html = `<!doctype html><html><body style="margin:0;background:#f2f2f1;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;color:#141414">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;border-radius:2px;background:#ffffff;border:1px solid #141414">
<tr><td style="padding:32px">
<p style="margin:0 0 24px;font-size:17px;font-weight:800;letter-spacing:-0.03em">Stepwise</p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.6">${escapeHtml(options.intro)}</p>
<a href="${escapeHtml(options.url)}" style="display:inline-block;background:#f6ec2e;color:#141414;text-decoration:none;font-size:14px;font-weight:700;padding:12px 20px;border-radius:2px">${escapeHtml(options.action)}</a>
<p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#4f4f4d">${escapeHtml(options.outro)}</p>
</td></tr></table></td></tr></table></body></html>`;
  return { to: options.to, subject: options.subject, text, html };
}
