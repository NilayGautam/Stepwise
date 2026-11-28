import { describe, expect, it } from "vitest";

import { outlierMessage, outliers } from "./sanity";

describe("outliers", () => {
  it("flags a value a decimal point away from the others", () => {
    const got = outliers([23.45, 2345, 23.6]);
    expect([...got.keys()]).toEqual([1]);
    expect(got.get(1)).toEqual({ factor: 100, direction: "high" });
  });

  it("flags a value typed in the wrong unit, too small", () => {
    expect(outliers([0.5104, 0.5087, 0.0005]).get(2)).toEqual({ factor: 1000, direction: "low" });
  });

  it("leaves ordinary trial-to-trial spread alone", () => {
    expect(outliers([1.52, 1.74, 2.01, 1.68]).size).toBe(0);
  });

  it("needs at least three values and ignores empty, zero and negative ones", () => {
    expect(outliers([12, 1200]).size).toBe(0);
    expect(outliers([12, null, 0, -3, 1200]).size).toBe(0);
  });

  it("explains the likely slip", () => {
    expect(outlierMessage({ factor: 1000, direction: "high" })).toMatch(/1,000x bigger/);
  });
});
