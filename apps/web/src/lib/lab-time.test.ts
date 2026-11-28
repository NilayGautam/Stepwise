import { describe, expect, it } from "vitest";

import { formatMinutes, minutesLeft, withoutHidden, type TimedStep } from "./lab-time";

const step = (
  id: string,
  minutes: number | null,
  kind = "action",
  duringWait: string | null = null,
): TimedStep => ({
  id,
  kind,
  minutes,
  duringWait,
  fieldIds: [],
});

describe("minutesLeft", () => {
  it("adds up steps that aren't done", () => {
    expect(minutesLeft([step("a", 3), step("b", 4), step("c", 5)], new Set(["b"]))).toBe(8);
  });

  it("counts work done during a wait inside the wait", () => {
    const steps = [
      step("w", 20, "wait"),
      step("x", 5, "action", "w"),
      step("y", 4, "action", "w"),
      step("z", 3),
    ];
    expect(minutesLeft(steps, new Set())).toBe(23);
  });

  it("lets overlapping work exceed a short wait", () => {
    const steps = [step("w", 5, "wait"), step("x", 8, "action", "w")];
    expect(minutesLeft(steps, new Set())).toBe(8);
  });

  it("counts overlapping work normally once its wait is done", () => {
    const steps = [step("w", 20, "wait"), step("x", 5, "action", "w")];
    expect(minutesLeft(steps, new Set(["w"]))).toBe(5);
  });

  it("has no estimate without any durations", () => {
    expect(minutesLeft([step("a", null)], new Set())).toBeNull();
  });
});

describe("formatMinutes", () => {
  it("rounds so it doesn't look precise", () => {
    expect(formatMinutes(0.4)).toBe("about 1 min");
    expect(formatMinutes(8)).toBe("about 8 min");
    expect(formatMinutes(33)).toBe("about 35 min");
    expect(formatMinutes(78)).toBe("about 1 h 20 min");
    expect(formatMinutes(121)).toBe("about 2 h");
  });
});

describe("withoutHidden", () => {
  const input = (id: string, kind: string, fieldIds: string[]): TimedStep => ({
    id,
    kind,
    minutes: 2,
    duringWait: null,
    fieldIds,
  });
  const steps = [
    input("a", "input", ["f1"]),
    input("b", "input", ["f1", "f2"]),
    input("c", "action", []),
  ];

  it("drops an input step only when every space it collects is hidden", () => {
    expect(withoutHidden(steps, new Set(["f1"])).map((s) => s.id)).toEqual(["b", "c"]);
    expect(withoutHidden(steps, new Set()).map((s) => s.id)).toEqual(["a", "b", "c"]);
  });
});
