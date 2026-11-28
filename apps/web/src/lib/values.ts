import type { ChoiceValue, ImageValue, TableValue, TemplateField } from "@stepwise/schema";

/** A student's value for one field, as stored and sent to the engine. */
export type FieldValue = string | ChoiceValue | TableValue | ImageValue;

export const NUMBER = /^\s*[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?\s*$/;
const MAX_TEXT = 10_000;
const MAX_CELL = 200;

export type Validation = { ok: true; value: FieldValue | null } | { ok: false; message: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Validate and normalize a value for a field. ``null`` (or an empty value) clears the field.
 * Runs in the browser for instant feedback and on the server as the authority.
 */
export function validateValue(field: TemplateField, raw: unknown): Validation {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  switch (field.type) {
    case "text":
    case "date":
    case "initials": {
      if (typeof raw !== "string") return { ok: false, message: "Enter text." };
      const max = field.type === "initials" ? 12 : MAX_TEXT;
      if (raw.length > max) return { ok: false, message: `Keep this under ${max} characters.` };
      return { ok: true, value: raw.trim() === "" ? null : raw };
    }
    case "number": {
      if (typeof raw !== "string") return { ok: false, message: "Enter a number." };
      if (raw.trim() === "") return { ok: true, value: null };
      if (!NUMBER.test(raw)) return { ok: false, message: "Enter a number, like 12.5 or 3e-4." };
      return { ok: true, value: raw.trim() };
    }
    case "choice": {
      if (!isRecord(raw) || !Array.isArray(raw.selected)) {
        return { ok: false, message: "Choose an option." };
      }
      const keys = new Set((field.choice?.options ?? []).map((o) => o.key));
      const selected = raw.selected.filter((k): k is string => typeof k === "string");
      if (selected.some((k) => !keys.has(k))) return { ok: false, message: "Unknown option." };
      if (!field.choice?.multiple && selected.length > 1) {
        return { ok: false, message: "Choose only one option." };
      }
      return { ok: true, value: selected.length ? { selected: [...new Set(selected)] } : null };
    }
    case "table": {
      if (!isRecord(raw) || !isRecord(raw.cells)) return { ok: false, message: "Invalid table." };
      const spec = field.table;
      if (!spec) return { ok: false, message: "This table has no layout." };
      const cols = new Map(spec.columns.map((c) => [c.key, c]));
      const growth = tableGrowth(spec);
      const extraKeys = Array.from(
        { length: growth ? MAX_EXTRA_ROWS : 0 },
        (_, i) => `extra_${i + 1}`,
      );
      const rows = new Set([...spec.rows.map((r) => r.key), ...extraKeys]);
      const inputs = new Set([
        ...spec.cells.map((c) => `${c.row}\u0000${c.col}`),
        ...extraKeys.flatMap((r) => (growth?.columns ?? []).map((c) => `${r}\u0000${c.key}`)),
      ]);
      const cells: Record<string, Record<string, string>> = {};
      let any = false;
      for (const [rowKey, rowValue] of Object.entries(raw.cells)) {
        if (!rows.has(rowKey) || !isRecord(rowValue)) return { ok: false, message: "Unknown row." };
        for (const [colKey, cellValue] of Object.entries(rowValue)) {
          const col = cols.get(colKey);
          if (!col || typeof cellValue !== "string") {
            return { ok: false, message: "Unknown column." };
          }
          if (!inputs.has(`${rowKey}\u0000${colKey}`)) {
            return { ok: false, message: "That cell is not an input." };
          }
          if (cellValue.length > MAX_CELL) {
            return { ok: false, message: `Keep each cell under ${MAX_CELL} characters.` };
          }
          if (cellValue.trim() === "") continue;
          if (col.type === "number" && !NUMBER.test(cellValue)) {
            return { ok: false, message: `${col.label}: enter a number.` };
          }
          (cells[rowKey] ??= {})[colKey] = cellValue.trim();
          any = true;
        }
      }
      return { ok: true, value: any ? { cells } : null };
    }
    case "image": {
      if (
        !isRecord(raw) ||
        typeof raw.blob !== "string" ||
        (raw.content_type !== "image/png" && raw.content_type !== "image/jpeg") ||
        typeof raw.width !== "number" ||
        typeof raw.height !== "number" ||
        raw.width <= 0 ||
        raw.height <= 0 ||
        (raw.strokes != null && typeof raw.strokes !== "string")
      ) {
        return { ok: false, message: "Invalid image." };
      }
      return {
        ok: true,
        value: {
          blob: raw.blob,
          content_type: raw.content_type,
          width: Math.round(raw.width),
          height: Math.round(raw.height),
          strokes: typeof raw.strokes === "string" ? raw.strokes : null,
        },
      };
    }
  }
}

/** Whether a field has a value (used for progress and the Finish checklist). */
export function hasValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (isRecord(value) && Array.isArray(value.selected)) return value.selected.length > 0;
  if (isRecord(value) && isRecord(value.cells)) return Object.keys(value.cells).length > 0;
  return isRecord(value) && typeof value.blob === "string";
}

export const MAX_EXTRA_ROWS = 20;

type TableSpecLike = NonNullable<TemplateField["table"]>;

/**
 * Whether a table can take extra rows (more trials than the manual printed), and which columns
 * a new row has. Only Word tables can grow: the new rows are copies of the last input row.
 */
export function tableGrowth(
  spec: TableSpecLike,
): { lastRow: TableSpecLike["rows"][number]; columns: TableSpecLike["columns"] } | null {
  if (!spec.cells.length || !spec.cells.every((c) => c.anchor.kind === "docx_cell")) return null;
  const inputs = new Set(spec.cells.map((c) => `${c.row}\u0000${c.col}`));
  const lastRow = [...spec.rows]
    .reverse()
    .find((r) => spec.columns.some((c) => inputs.has(`${r.key}\u0000${c.key}`)));
  if (!lastRow) return null;
  const columns = spec.columns.filter((c) => inputs.has(`${lastRow.key}\u0000${c.key}`));
  return columns.length ? { lastRow, columns } : null;
}
