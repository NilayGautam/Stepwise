import vectors from "@stepwise/schema/formula-vectors.json";
import { describe, expect, it } from "vitest";

import { evaluate, FormulaError, formatResult } from "./formula";

type Case = {
  formula: string;
  result?: number;
  error?: string;
  row?: Record<string, number>;
};

describe("formula language matches the engine (shared vectors)", () => {
  for (const c of vectors.cases as Case[]) {
    it(c.formula, () => {
      const env = { ...vectors.env, row: c.row };
      if (c.error !== undefined) {
        expect(() => evaluate(c.formula, env)).toThrow(new FormulaError(c.error));
      } else {
        expect(evaluate(c.formula, env)).toBeCloseTo(c.result ?? Number.NaN, 12);
      }
    });
  }
});

describe("formatResult", () => {
  it("uses the field's decimals", () => {
    expect(formatResult(0.101234, 4)).toBe("0.1012");
  });
  it("trims noise without decimals", () => {
    expect(formatResult(24.725000000000001, null)).toBe("24.725");
  });
  it("switches to exponent form for tiny values", () => {
    expect(formatResult(0.0000123, undefined)).toBe("1.230e-5");
  });
});
