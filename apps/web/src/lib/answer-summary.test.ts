import type { TemplateField } from "@stepwise/schema";
import { describe, expect, it } from "vitest";

import { answerSummary } from "./answer-summary";

const field = (extra: Partial<TemplateField>) => ({ type: "text", ...extra }) as TemplateField;

describe("answerSummary", () => {
  it("has no line for an empty answer", () => {
    expect(answerSummary(field({}), null)).toBeNull();
    expect(answerSummary(field({}), "  ")).toBeNull();
  });

  it("adds a number's unit", () => {
    const molar = field({
      type: "number",
      number: { unit: "g/mol", decimals: null, unit_printed: true },
    });
    expect(answerSummary(molar, "204.22")).toBe("204.22 g/mol");
  });

  it("shortens long writing", () => {
    expect(answerSummary(field({}), "word ".repeat(30))?.length).toBe(60);
  });

  it("names chosen options", () => {
    const choice = field({
      type: "choice",
      choice: {
        multiple: true,
        options: [
          { key: "a", label: "Pink" },
          { key: "b", label: "Clear" },
        ],
      } as TemplateField["choice"],
    });
    expect(answerSummary(choice, { selected: ["b", "a"] })).toBe("Clear, Pink");
  });

  it("counts a table's filled cells", () => {
    const table = field({
      type: "table",
      table: {
        cells: new Array<unknown>(6).fill(null),
        columns: [],
        rows: [],
      } as unknown as TemplateField["table"],
    });
    expect(answerSummary(table, { cells: { r1: { m: "0.51", v: "" }, r2: { m: "0.49" } } })).toBe(
      "2 of 6 cells filled",
    );
  });
});
