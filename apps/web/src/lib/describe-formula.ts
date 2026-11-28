import type { TemplateField } from "@stepwise/schema";

/**
 * Turn a formula into something a student can read, using the fields' own labels:
 * "s3_data[trial_1][mass] / s2_molar_mass" becomes "Mass (Trial 1) / Molar mass".
 */
export function describeFormula(expression: string, fields: Map<string, TemplateField>): string {
  const tableRef = /\b(s\d+_[a-z0-9_]+)\[([^\]]+)\]\[([^\]]+)\]/g;
  const fieldRef = /\b(s\d+_[a-z0-9_]+)\b/g;
  const withCells = expression.replace(tableRef, (whole, id: string, row: string, col: string) => {
    const spec = fields.get(id)?.table;
    if (!spec) return whole;
    const column = spec.columns.find((c) => c.key === col)?.label ?? col;
    if (row === "*") return `all ${column}`;
    const rowLabel = spec.rows.find((r) => r.key === row)?.label ?? row;
    return `${column} (${rowLabel})`;
  });
  return withCells
    .replace(fieldRef, (id: string) => fields.get(id)?.label ?? id)
    .replace(/\s*\*\s*/g, " × ")
    .replace(/\s*\/\s*/g, " ÷ ")
    .replace(/\s+/g, " ")
    .trim();
}
