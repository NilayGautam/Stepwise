import type { TemplateField } from "@stepwise/schema";
import { describe, expect, it } from "vitest";

import { hasValue, MAX_EXTRA_ROWS, validateValue } from "./values";

const base = { id: "s1_x", section_id: "s1", label: "X", kind: "measurement" } as const;

describe("validateValue", () => {
  it("accepts numbers as typed and rejects text", () => {
    const field = { ...base, type: "number" } as TemplateField;
    expect(validateValue(field, " 0.250 ")).toEqual({ ok: true, value: "0.250" });
    expect(validateValue(field, "abc").ok).toBe(false);
    expect(validateValue(field, "")).toEqual({ ok: true, value: null });
  });

  it("enforces single choice", () => {
    const field = {
      ...base,
      type: "choice",
      choice: {
        multiple: false,
        options: [
          { key: "yes", label: "Yes" },
          { key: "no", label: "No" },
        ],
      },
    } as TemplateField;
    expect(validateValue(field, { selected: ["yes"] }).ok).toBe(true);
    expect(validateValue(field, { selected: ["yes", "no"] }).ok).toBe(false);
    expect(validateValue(field, { selected: ["maybe"] }).ok).toBe(false);
  });

  it("only accepts input cells in tables, numeric where required", () => {
    const field = {
      ...base,
      type: "table",
      table: {
        columns: [{ key: "mass", label: "Mass", type: "number" }],
        rows: [{ key: "t1", label: "1" }],
        cells: [
          { row: "t1", col: "mass", anchor: { kind: "docx_cell", table: "1", row: 1, col: 1 } },
        ],
      },
    } as TemplateField;
    expect(validateValue(field, { cells: { t1: { mass: "1.2" } } })).toEqual({
      ok: true,
      value: { cells: { t1: { mass: "1.2" } } },
    });
    expect(validateValue(field, { cells: { t1: { mass: "heavy" } } }).ok).toBe(false);
    expect(validateValue(field, { cells: { t2: { mass: "1" } } }).ok).toBe(false);
    expect(validateValue(field, { cells: { t1: { mass: "" } } })).toEqual({
      ok: true,
      value: null,
    });
  });
});

describe("hasValue", () => {
  it("treats empty selections and tables as empty", () => {
    expect(hasValue({ selected: [] })).toBe(false);
    expect(hasValue({ cells: {} })).toBe(false);
    expect(hasValue("  ")).toBe(false);
    expect(hasValue("x")).toBe(true);
  });

  it("lets a Word table take extra rows in its last row's columns, but not a PDF table", () => {
    const table = (kind: "docx_cell" | "pdf_region") =>
      ({
        ...base,
        type: "table",
        table: {
          columns: [
            { key: "trial", label: "Trial", type: "text" },
            { key: "mass", label: "Mass", type: "number" },
          ],
          rows: [{ key: "t1", label: "1" }],
          cells: [
            {
              row: "t1",
              col: "mass",
              anchor:
                kind === "docx_cell"
                  ? { kind, table: "1", row: 1, col: 1 }
                  : { kind, page: 0, rect: { x0: 0, y0: 0, x1: 10, y1: 10 }, baselines: [] },
            },
          ],
        },
      }) as unknown as TemplateField;
    const word = table("docx_cell");
    expect(validateValue(word, { cells: { extra_2: { mass: "0.51" } } }).ok).toBe(true);
    expect(validateValue(word, { cells: { extra_1: { trial: "4" } } }).ok).toBe(false);
    expect(
      validateValue(word, { cells: { [`extra_${MAX_EXTRA_ROWS + 1}`]: { mass: "1" } } }).ok,
    ).toBe(false);
    expect(validateValue(table("pdf_region"), { cells: { extra_1: { mass: "1" } } }).ok).toBe(
      false,
    );
  });
});
