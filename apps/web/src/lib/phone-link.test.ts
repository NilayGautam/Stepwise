import { describe, expect, it } from "vitest";

import { linkEnd, shouldTouch } from "./phone-link";

const now = new Date("2026-11-28T12:00:00Z");
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const alive = { computerAlive: true, labTrashed: false };

describe("linkEnd", () => {
  it("keeps an active link", () => {
    expect(linkEnd({ endedAt: null, lastActiveAt: ago(30) }, now, alive)).toBeNull();
  });

  it("ends after two hours without activity", () => {
    expect(linkEnd({ endedAt: null, lastActiveAt: ago(119) }, now, alive)).toBeNull();
    expect(linkEnd({ endedAt: null, lastActiveAt: ago(121) }, now, alive)).toBe("idle");
  });

  it("ends with the computer's session and when the lab is trashed", () => {
    const fresh = { endedAt: null, lastActiveAt: ago(1) };
    expect(linkEnd(fresh, now, { computerAlive: false, labTrashed: false })).toBe("computer_gone");
    expect(linkEnd(fresh, now, { computerAlive: true, labTrashed: true })).toBe("lab_trashed");
  });

  it("stays ended once ended", () => {
    expect(linkEnd({ endedAt: ago(5), lastActiveAt: ago(1) }, now, alive)).toBe("ended");
  });
});

describe("shouldTouch", () => {
  it("writes activity at most once a minute", () => {
    expect(shouldTouch(new Date(now.getTime() - 2_000), now)).toBe(false);
    expect(shouldTouch(ago(1), now)).toBe(true);
  });
});
