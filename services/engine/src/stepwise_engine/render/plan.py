"""Turn a template plus student values into a flat list of anchor writes.

This layer is format-agnostic: it knows about field types and values, not about OOXML or PDF.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import cast

from stepwise_engine.schema import (
    Anchor,
    ChoiceValue,
    DocxCellAnchor,
    FieldType,
    FieldValue,
    ImageValue,
    LabTemplate,
    TableValue,
    TemplateField,
    VerificationIssue,
)

EXTRA_ROW = re.compile(r"extra_(\d+)")
NUMBER = re.compile(r"^\s*[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?\s*$")


@dataclass(frozen=True)
class TextWrite:
    field_id: str
    anchor: Anchor
    text: str
    multiline: bool


@dataclass(frozen=True)
class CheckWrite:
    field_id: str
    anchor: Anchor


@dataclass(frozen=True)
class ImageWrite:
    field_id: str
    anchor: Anchor
    data: bytes
    content_type: str
    width: int
    height: int


@dataclass(frozen=True)
class RowsWrite:
    """Extra rows a student added to a Word table that ran out of room (more trials than the
    manual printed). New rows are copies of the table's last input row, inserted after it;
    ``rows`` holds each new row's text by column index."""

    field_id: str
    anchor: DocxCellAnchor  # the last input row: new rows go right after it
    rows: tuple[tuple[tuple[int, str], ...], ...]


type Write = TextWrite | CheckWrite | ImageWrite | RowsWrite

type ImageLoader = Callable[[ImageValue], bytes]


def all_fields(template: LabTemplate) -> list[TemplateField]:
    return [f for s in template.sections for f in s.fields]


def plan_writes(
    template: LabTemplate,
    values: dict[str, FieldValue],
    load_image: ImageLoader,
) -> tuple[list[Write], list[VerificationIssue]]:
    writes: list[Write] = []
    issues: list[VerificationIssue] = []
    fields = {f.id: f for f in all_fields(template)}

    for field_id in values:
        if field_id not in fields:
            issues.append(VerificationIssue(field_id=field_id, message="Unknown field."))

    for field in fields.values():
        value = values.get(field.id)
        if value is None:
            continue
        try:
            writes.extend(_field_writes(field, value, load_image))
        except ValueError as exc:
            issues.append(VerificationIssue(field_id=field.id, message=str(exc)))
    return writes, issues


def _require_anchor(field: TemplateField) -> Anchor:
    if field.anchor is None:
        msg = "This field has no place in the document to write to."
        raise ValueError(msg)
    return field.anchor


def _field_writes(field: TemplateField, value: FieldValue, load_image: ImageLoader) -> list[Write]:
    match field.type:
        case FieldType.TEXT | FieldType.DATE | FieldType.INITIALS:
            if not isinstance(value, str):
                msg = "Expected text."
                raise ValueError(msg)
            if not value.strip():
                return []
            return [TextWrite(field.id, _require_anchor(field), value.strip(), field.multiline)]

        case FieldType.NUMBER:
            if not isinstance(value, str):
                msg = "Expected a number."
                raise ValueError(msg)
            if not value.strip():
                return []
            if not NUMBER.match(value):
                msg = f"'{value}' is not a number."
                raise ValueError(msg)
            text = value.strip()
            spec = field.number
            if spec is not None and spec.unit and not spec.unit_printed:
                text = f"{text} {spec.unit}"
            return [TextWrite(field.id, _require_anchor(field), text, multiline=False)]

        case FieldType.CHOICE:
            if not isinstance(value, ChoiceValue):
                msg = "Expected a choice."
                raise ValueError(msg)
            if field.choice is None:
                msg = "Choice field has no options."
                raise ValueError(msg)
            options = {o.key: o for o in field.choice.options}
            unknown = [k for k in value.selected if k not in options]
            if unknown:
                msg = f"Unknown option(s): {', '.join(unknown)}."
                raise ValueError(msg)
            if not field.choice.multiple and len(value.selected) > 1:
                msg = "Only one option can be selected."
                raise ValueError(msg)
            out: list[Write] = []
            labels: list[str] = []
            for key in value.selected:
                option = options[key]
                if option.anchor is not None:
                    out.append(CheckWrite(field.id, option.anchor))
                else:
                    labels.append(option.label)
            if labels:
                if field.anchor is None:
                    msg = "Selected option has no checkbox and the field has no answer space."
                    raise ValueError(msg)
                out.append(TextWrite(field.id, field.anchor, ", ".join(labels), multiline=False))
            return out

        case FieldType.TABLE:
            if not isinstance(value, TableValue):
                msg = "Expected table values."
                raise ValueError(msg)
            if field.table is None:
                msg = "Table field has no table layout."
                raise ValueError(msg)
            cell_anchors = {(c.row, c.col): c.anchor for c in field.table.cells}
            known_rows = {r.key for r in field.table.rows}
            out: list[Write] = []
            extra = sorted(
                (int(m.group(1)), k)
                for k in value.cells
                if k not in known_rows and (m := EXTRA_ROW.fullmatch(k))
            )
            if extra:
                out.append(_extra_rows(field, [value.cells[k] for _, k in extra]))
            for row_key, cols in value.cells.items():
                if row_key not in known_rows and EXTRA_ROW.fullmatch(row_key):
                    continue
                for col_key, cell_value in cols.items():
                    if not cell_value.strip():
                        continue
                    anchor = cell_anchors.get((row_key, col_key))
                    if anchor is None:
                        msg = f"No cell for row '{row_key}', column '{col_key}'."
                        raise ValueError(msg)
                    out.append(TextWrite(field.id, anchor, cell_value.strip(), multiline=False))
            return out

        case FieldType.IMAGE:
            if not isinstance(value, ImageValue):
                msg = "Expected an image."
                raise ValueError(msg)
            data = load_image(value)
            return [
                ImageWrite(
                    field.id,
                    _require_anchor(field),
                    data,
                    value.content_type,
                    value.width,
                    value.height,
                )
            ]


def _extra_rows(field: TemplateField, rows: list[dict[str, str]]) -> RowsWrite:
    """Plan extra table rows, which only Word tables can take (a PDF's table is printed)."""
    assert field.table is not None
    anchors = [c for c in field.table.cells if isinstance(c.anchor, DocxCellAnchor)]
    if not anchors or len(anchors) != len(field.table.cells):
        msg = "Extra rows can only be added to a Word table."
        raise ValueError(msg)
    tables = {cast(DocxCellAnchor, c.anchor).table for c in anchors}
    if len(tables) != 1:
        msg = "This table's cells are split across tables."
        raise ValueError(msg)
    base = max(anchors, key=lambda c: cast(DocxCellAnchor, c.anchor).row)
    base_anchor = cast(DocxCellAnchor, base.anchor)
    col_index = {
        c.col: cast(DocxCellAnchor, c.anchor).col
        for c in anchors
        if cast(DocxCellAnchor, c.anchor).row == base_anchor.row
    }
    planned: list[tuple[tuple[int, str], ...]] = []
    for row in rows:
        cells: list[tuple[int, str]] = []
        for col_key, text in row.items():
            if col_key not in col_index:
                msg = f"Column '{col_key}' has no cell in the table's last row."
                raise ValueError(msg)
            if text.strip():
                cells.append((col_index[col_key], text.strip()))
        planned.append(tuple(sorted(cells)))
    return RowsWrite(field.id, base_anchor, tuple(planned))
