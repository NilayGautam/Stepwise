/**
 * Lifetime rules for a phone camera link (spec/Tech.md, Phone camera for a session; ADR 0009).
 * Pure, so they can be tested without a database.
 */
export const PHONE_IDLE_HOURS = 2;
export const PHONE_UPLOADS_PER_HOUR = 60;
/** How often the phone checks which step the computer is on, while its page is visible. */
export const PHONE_POLL_MS = 2_000;
/** ...and while its page is hidden. */
export const PHONE_HIDDEN_POLL_MS = 15_000;
/** How often the computer checks for new photos while it is on a step with an image input. */
export const COMPUTER_POLL_MS = 2_000;
/** Activity is written at most this often, so a phone polling every 2 s doesn't write each time. */
export const TOUCH_EVERY_MS = 60_000;

export type LinkEnd = "ended" | "idle" | "computer_gone" | "lab_trashed";

export function linkEnd(
  link: { endedAt: Date | null; lastActiveAt: Date },
  now: Date,
  context: { computerAlive: boolean; labTrashed: boolean },
): LinkEnd | null {
  if (link.endedAt) return "ended";
  if (context.labTrashed) return "lab_trashed";
  if (!context.computerAlive) return "computer_gone";
  if (now.getTime() - link.lastActiveAt.getTime() > PHONE_IDLE_HOURS * 3_600_000) return "idle";
  return null;
}

export function shouldTouch(lastActiveAt: Date, now: Date): boolean {
  return now.getTime() - lastActiveAt.getTime() >= TOUCH_EVERY_MS;
}
