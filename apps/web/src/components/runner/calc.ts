import type { TemplateField } from "@stepwise/schema";

import { evaluate, formatResult, FormulaError, type FormulaEnv } from "@/lib/formula";
import type { StoredValue } from "@/lib/lab-types";
import { NUMBER } from "@/lib/values";

/** Build the formula environment from the student's own entered values. */
export function formulaEnv(
  fields: Map<string, TemplateField>,
  values: Record<string, StoredValue>,
): FormulaEnv {
  const env: FormulaEnv = { numbers: {}, tables: {} };
  for (const [id, stored] of Object.entries(values)) {
    const field = fields.get(id);
    const value = stored.value;
    if (!field || value === null) continue;
    if (field.type === "number" && typeof value === "string" && NUMBER.test(value)) {
      env.numbers[id] = Number(value);
    }
    if (field.type === "table" && typeof value === "object" && "cells" in value) {
      const numeric = new Set(
        field.table?.columns.filter((c) => c.type === "number").map((c) => c.key),
      );
      const table: Record<string, Record<string, number>> = {};
      for (const [row, cols] of Object.entries(value.cells)) {
        for (const [col, text] of Object.entries(cols)) {
          if (numeric.has(col) && NUMBER.test(text)) (table[row] ??= {})[col] = Number(text);
        }
      }
      env.tables[id] = table;
    }
  }
  return env;
}

export type CalcResult = { ok: true; text: string } | { ok: false; message: string };

export function calculate(
  expression: string,
  env: FormulaEnv,
  decimals?: number | null,
): CalcResult {
  try {
    return { ok: true, text: formatResult(evaluate(expression, env), decimals) };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof FormulaError ? error.message : "This can't be calculated yet.",
    };
  }
}
