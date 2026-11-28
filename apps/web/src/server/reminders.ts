import "server-only";

import { and, eq, gt, isNotNull, isNull, lte } from "drizzle-orm";

import { db } from "./db/client";
import { lab, user } from "./db/schema";
import { actionEmail, sendEmail } from "./email";
import { env } from "./env";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Email a reminder for every unfinished lab due within the next day whose owner asked for one.
 * Runs every 30 minutes from the Worker's cron; each lab is reminded once per due date (setting
 * a new date clears reminderSentAt).
 */
export async function sendDueReminders(now = new Date()): Promise<number> {
  const database = db();
  const due = await database
    .select({ lab, email: user.email, name: user.name })
    .from(lab)
    .innerJoin(user, eq(user.id, lab.userId))
    .where(
      and(
        isNotNull(lab.dueAt),
        gt(lab.dueAt, now),
        lte(lab.dueAt, new Date(now.getTime() + DAY)),
        eq(lab.remindBeforeDue, true),
        isNull(lab.reminderSentAt),
        isNull(lab.finishedAt),
        isNull(lab.deletedAt),
      ),
    );
  let sent = 0;
  for (const row of due) {
    // Claim the reminder first so two overlapping runs can't both send it.
    const claimed = await database
      .update(lab)
      .set({ reminderSentAt: now })
      .where(and(eq(lab.id, row.lab.id), isNull(lab.reminderSentAt)))
      .returning({ id: lab.id });
    if (!claimed.length || !row.lab.dueAt) continue;
    const when = formatDue(row.lab.dueAt, row.lab.dueTimeZone);
    await sendEmail(
      actionEmail({
        to: row.email,
        subject: `${row.lab.name} is due ${when}`,
        intro: `Hi ${row.name.split(" ")[0] ?? ""}, "${row.lab.name}" is due ${when}. Your steps and answers are where you left them.`,
        action: "Open the lab",
        url: new URL(`/labs/${row.lab.id}`, env().APP_URL).toString(),
        outro: "You get this once per due date. Change or remove the due date in your Lab Locker.",
      }),
    );
    sent++;
  }
  return sent;
}

/** "tomorrow at 9:00 AM" style, in the student's own time zone when known. */
export function formatDue(at: Date, timeZone: string | null, now = new Date()): string {
  const tz = timeZone ?? "UTC";
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
  const zone = timeZone ? "" : " UTC";
  if (day(at) === day(now)) return `today at ${time}${zone}`;
  if (day(at) === day(new Date(now.getTime() + DAY))) return `tomorrow at ${time}${zone}`;
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(at);
  return `${date} at ${time}${zone}`;
}
