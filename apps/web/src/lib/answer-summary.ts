import type { TemplateField } from "@stepwise/schema";

import { hasValue, type FieldValue } from "./values";

/**
 * One line for an answer shown somewhere other than where it is collected, such as a
 * calculation step listing the answers it uses. ``null`` when there is no answer yet.
 */
export function answerSummary(field: TemplateField, value: FieldValue | null | undefined) {
  if (value === null || value === undefined || !hasValue(value)) return null;
  if (typeof value === "string") {
    const text = value.trim().replace(/\s+/g, " ");
    const unit = field.number?.unit;
    if (field.type === "number" && unit) return `${text} ${unit}`;
    return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  }
  if ("selected" in value) {
    const labels = new Map(field.choice?.options.map((o) => [o.key, o.label]));
    return value.selected.map((k) => labels.get(k) ?? k).join(", ");
  }
  if ("cells" in value) {
    const filled = Object.values(value.cells).reduce(
      (n, row) => n + Object.values(row).filter((v) => v.trim() !== "").length,
      0,
    );
    const total = field.table?.cells.length ?? filled;
    return `${filled} of ${total} cells filled`;
  }
  return "Picture added";
}
