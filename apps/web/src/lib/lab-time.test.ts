import { describe, expect, it } from "vitest";

import { withoutHidden, type TimedStep } from "./lab-time";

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
