import { describe, expect, it } from "vitest";

import {
  formatRoomCode,
  normalizeAnswer,
  normalizeRoomCode,
  ROOM_CODE_ALPHABET,
} from "./room-code";

describe("room codes", () => {
  it("ignore case, spaces, and dashes", () => {
    expect(normalizeRoomCode(" k7qm-x4p9 ")).toBe("K7QMX4P9");
    expect(normalizeRoomCode("K7QM X4P9")).toBe("K7QMX4P9");
  });

  it("are shown in two groups of four", () => {
    expect(formatRoomCode("K7QMX4P9")).toBe("K7QM-X4P9");
  });

  it("never use look-alike characters", () => {
    for (const c of "01OILU") expect(ROOM_CODE_ALPHABET).not.toContain(c);
  });
});

describe("secret answers", () => {
  it("compare without case or extra spaces", () => {
    expect(normalizeAnswer("  Ms.   Okafor ")).toBe("ms. okafor");
    expect(normalizeAnswer("ＢＩＯ")).toBe("bio");
  });
});
