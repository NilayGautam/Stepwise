import { describe, expect, it } from "vitest";

import { dueLabel } from "./due";

const tz = "America/Chicago";
const now = new Date("2026-12-01T15:00:00Z"); // Tue Dec 1, 9:00 AM in Chicago

describe("dueLabel", () => {
  it("says today and tomorrow with a time", () => {
    expect(dueLabel("2026-12-01T23:00:00Z", now, tz)).toEqual({
      text: "Due today, 5:00 PM",
      tone: "soon",
    });
    expect(dueLabel("2026-12-02T15:30:00Z", now, tz)).toEqual({
      text: "Due tomorrow, 9:30 AM",
      tone: "soon",
    });
  });

  it("uses a short date further out, and says when it's past", () => {
    expect(dueLabel("2026-12-10T05:59:00Z", now, tz)).toEqual({
      text: "Due Wed, Dec 9",
      tone: "later",
    });
    expect(dueLabel("2026-12-01T14:00:00Z", now, tz)).toEqual({ text: "Overdue", tone: "overdue" });
  });
});
