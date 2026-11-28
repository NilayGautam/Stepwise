/** How a lab's due date reads on its Locker card, relative to now in the viewer's time zone. */
export type DueLabel = { text: string; tone: "overdue" | "soon" | "later" };

const DAY = 24 * 60 * 60 * 1000;

function dayKey(d: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);
}

export function dueLabel(dueAt: string, now = new Date(), timeZone?: string): DueLabel {
  const at = new Date(dueAt);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
  if (at.getTime() <= now.getTime()) {
    return { text: "Overdue", tone: "overdue" };
  }
  if (dayKey(at, timeZone) === dayKey(now, timeZone)) {
    return { text: `Due today, ${time}`, tone: "soon" };
  }
  if (dayKey(at, timeZone) === dayKey(new Date(now.getTime() + DAY), timeZone)) {
    return { text: `Due tomorrow, ${time}`, tone: "soon" };
  }
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(at);
  return { text: `Due ${date}`, tone: at.getTime() - now.getTime() < 3 * DAY ? "soon" : "later" };
}

/** The date and time inputs' values for an ISO timestamp, in local time. */
export function toInputs(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: "", time: "23:59" };
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}
