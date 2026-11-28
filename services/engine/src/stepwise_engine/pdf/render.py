"""Write values into a PDF at their anchors, then verify the saved result.

- Fillable fields are filled as form values with generated appearances (as a PDF editor does).
- On flat pages, text is written in a standard font that matches the neighboring text's family
  and size, sitting on answer lines where there are lines.
- Nothing Stepwise-specific is added: metadata is preserved apart from the modification date.
"""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, cast

import pymupdf

from stepwise_engine.pdf import raster
from stepwise_engine.pdf.ingest import adjust, widgets_of
from stepwise_engine.render.plan import CheckWrite, ImageWrite, RowsWrite, TextWrite, Write
from stepwise_engine.schema import (
    PdfCheckboxAnchor,
    PdfRegionAnchor,
    PdfWidgetAnchor,
    VerificationIssue,
)

MIN_FONT = 7.0
DEFAULT_FONT = 11.0
PAD = 3.0
SERIF = re.compile(r"times|serif|roman|georgia|cambria|garamond|minion|book|tiro|palatino", re.I)
MONO = re.compile(r"courier|mono|consol|menlo|cour", re.I)


class PdfRenderError(Exception):
    pass


@dataclass
class _Probe:
    field_id: str
    page: int
    kind: str  # "text" | "check" | "image" | "widget"
    rect: pymupdf.Rect
    expected: str = ""
    widget_name: str = ""
    widget_type: str = ""


def _morph(page: pymupdf.Page, skew: float) -> tuple[pymupdf.Point, pymupdf.Matrix] | None:
    """Rotation that carries a point on the straightened page onto the tilted scan."""
    if not skew:
        return None
    center = pymupdf.Point((page.rect.x0 + page.rect.x1) / 2, (page.rect.y0 + page.rect.y1) / 2)
    # PyMuPDF turns positive angles counterclockwise as seen on the page (y points down), the
    # opposite of how the tilt is measured.
    return center, pymupdf.Matrix(-skew)


def _on_page(page_rect: pymupdf.Rect, rect: pymupdf.Rect, skew: float) -> pymupdf.Rect:
    """Bounding box on the tilted scan of a rect on the straightened page."""
    if not skew:
        return rect
    corners = [rect.tl, rect.tr, rect.bl, rect.br]
    moved = [raster.rotate_about_center(page_rect, c, skew) for c in corners]
    return pymupdf.Rect(
        min(p.x for p in moved),
        min(p.y for p in moved),
        max(p.x for p in moved),
        max(p.y for p in moved),
    )


def _normalize(text: str) -> str:
    return re.sub(r"\s+", "", text).lower()


def _neighbor_font(page: pymupdf.Page, rect: pymupdf.Rect) -> tuple[str, float]:
    """Pick a base-14 font and size matching the text next to (or above) ``rect``."""
    data: dict[str, Any] = page.get_text("dict")  # type: ignore[assignment]
    best: tuple[float, str, float] | None = None
    for block in data.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                if not span.get("text", "").strip() or set(span["text"].strip()) <= {"_"}:
                    continue
                sb = pymupdf.Rect(span["bbox"])
                same_line = sb.y0 - 4 <= (rect.y0 + rect.y1) / 2 <= sb.y1 + 6
                if same_line:
                    dist = abs(rect.x0 - sb.x1)
                elif sb.y1 <= rect.y0 + 2:
                    dist = 1000 + (rect.y0 - sb.y1)
                else:
                    continue
                if best is None or dist < best[0]:
                    best = (dist, str(span.get("font", "")), float(span.get("size", DEFAULT_FONT)))
    if best is None:
        return "helv", DEFAULT_FONT
    _, font, size = best
    name = "tiro" if SERIF.search(font) else "cour" if MONO.search(font) else "helv"
    return name, max(8.0, min(size, 12.0))


def _wrap(text: str, font: str, size: float, width: float) -> list[str]:
    lines: list[str] = []
    for paragraph in text.split("\n"):
        words = paragraph.split()
        if not words:
            lines.append("")
            continue
        current = words[0]
        for word in words[1:]:
            candidate = f"{current} {word}"
            if pymupdf.get_text_length(candidate, fontname=font, fontsize=size) <= width:
                current = candidate
            else:
                lines.append(current)
                current = word
        lines.append(current)
    return lines


def _fits(lines: list[str], font: str, size: float, width: float) -> bool:
    return all(pymupdf.get_text_length(ln, fontname=font, fontsize=size) <= width for ln in lines)


def render_pdf(original: bytes, writes: Sequence[Write]) -> tuple[bytes, list[VerificationIssue]]:
    doc = pymupdf.open(stream=original, filetype="pdf")
    issues: list[VerificationIssue] = []
    probes: list[_Probe] = []
    try:
        for write in writes:
            try:
                probes.extend(_apply(doc, write))
            except PdfRenderError as exc:
                issues.append(VerificationIssue(field_id=write.field_id, message=str(exc)))
        metadata = dict(doc.metadata or {})
        metadata["modDate"] = datetime.now(UTC).strftime("D:%Y%m%d%H%M%S+00'00'")
        doc.set_metadata({k: v for k, v in metadata.items() if k != "format" and v is not None})
        data = doc.tobytes(garbage=1, deflate=True)
    finally:
        doc.close()
    issues.extend(_verify(data, probes))
    return data, issues


def _page(doc: pymupdf.Document, index: int) -> pymupdf.Page:
    if index < 0 or index >= doc.page_count:
        msg = "Anchor page does not exist."
        raise PdfRenderError(msg)
    return doc[index]


def _apply(doc: pymupdf.Document, write: Write) -> list[_Probe]:
    if isinstance(write, RowsWrite):
        msg = "Extra rows can only be added to a Word table."
        raise PdfRenderError(msg)
    anchor = write.anchor
    if isinstance(anchor, PdfWidgetAnchor):
        return [_fill_widget(doc, write, anchor)]

    if isinstance(write, CheckWrite):
        if not isinstance(anchor, PdfCheckboxAnchor):
            msg = f"Cannot check a {anchor.kind}."
            raise PdfRenderError(msg)
        page = _page(doc, anchor.page)
        r = pymupdf.Rect(anchor.rect.x0, anchor.rect.y0, anchor.rect.x1, anchor.rect.y1)
        size = min(r.width, r.height) * 1.05
        width = pymupdf.get_text_length("X", fontname="helv", fontsize=size)
        page.insert_text(
            (r.x0 + (r.width - width) / 2, r.y1 - (r.height - size * 0.72) / 2),
            "X",
            fontname="helv",
            fontsize=size,
            morph=_morph(page, anchor.skew),
        )
        r = _on_page(page.rect, r, anchor.skew)
        return [_Probe(write.field_id, anchor.page, "check", r, "X")]

    if not isinstance(anchor, PdfRegionAnchor):
        msg = f"{anchor.kind} is not a PDF anchor."
        raise PdfRenderError(msg)
    page = _page(doc, anchor.page)
    rect = pymupdf.Rect(anchor.rect.x0, anchor.rect.y0, anchor.rect.x1, anchor.rect.y1)

    skew = anchor.skew
    morph = _morph(page, skew)
    if isinstance(write, ImageWrite):
        if skew:
            return [_tilted_image(page, write, rect, skew, anchor.page)]
        page.insert_image(rect, stream=write.data, keep_proportion=True)
        return [_Probe(write.field_id, anchor.page, "image", rect)]

    assert isinstance(write, TextWrite)
    font, size = _neighbor_font(page, _on_page(page.rect, rect, skew))
    width = rect.width - 2 * PAD
    text = write.text if write.multiline or anchor.baselines == [] else " ".join(write.text.split())

    if anchor.baselines:
        slots = len(anchor.baselines)
        while True:
            lines = _wrap(text, font, size, width) if slots > 1 else [text]
            if len(lines) <= slots and _fits(lines, font, size, width):
                break
            if size <= MIN_FONT:
                msg = "The answer is too long for the space in the manual. Please shorten it."
                raise PdfRenderError(msg)
            size = max(MIN_FONT, size - 0.5)
        for line, baseline in zip(lines, anchor.baselines, strict=False):
            page.insert_text(
                (rect.x0 + PAD, baseline - 1.0), line, fontname=font, fontsize=size, morph=morph
            )
    else:
        line_height = 1.25
        while True:
            lines = _wrap(text, font, size, width)
            height = len(lines) * size * line_height
            if height <= rect.height - 2 * PAD + 0.5 and _fits(lines, font, size, width):
                break
            if size <= MIN_FONT:
                msg = "The answer is too long for the space in the manual. Please shorten it."
                raise PdfRenderError(msg)
            size = max(MIN_FONT, size - 0.5)
        if len(lines) == 1 and rect.height < 3 * size:
            # Single line in a small cell: center vertically.
            y = rect.y0 + (rect.height + size * 0.7) / 2
        else:
            y = rect.y0 + PAD + size
        for line in lines:
            page.insert_text((rect.x0 + PAD, y), line, fontname=font, fontsize=size, morph=morph)
            y += size * line_height
    return [
        _Probe(write.field_id, anchor.page, "text", _on_page(page.rect, rect, skew), write.text)
    ]


def _tilted_image(
    page: pymupdf.Page, write: ImageWrite, rect: pymupdf.Rect, skew: float, page_no: int
) -> _Probe:
    """Place a picture on a tilted scan turned with the page, as text is.

    The region is measured on the straightened page, and a drawing is made over a picture of
    that straightened region, so turning the picture back puts its strokes on the printed scale.
    The picture goes on a page of its own, which is shown rotated in the box around the turned
    region.
    """
    holder = pymupdf.open()
    sheet = holder.new_page(width=rect.width, height=rect.height)
    sheet.insert_image(sheet.rect, stream=write.data, keep_proportion=True)
    center = raster.rotate_about_center(page.rect, (rect.tl + rect.br) / 2, skew)
    angle = math.radians(skew)
    cos, sin = abs(math.cos(angle)), abs(math.sin(angle))
    half_w = (rect.width * cos + rect.height * sin) / 2
    half_h = (rect.width * sin + rect.height * cos) / 2
    box = pymupdf.Rect(center.x - half_w, center.y - half_h, center.x + half_w, center.y + half_h)
    # PyMuPDF turns a shown page by any angle; its type hints only say int.
    cast("Any", page).show_pdf_page(box, holder, 0, rotate=-skew)
    holder.close()
    return _Probe(write.field_id, page_no, "image", box)


def _fill_widget(doc: pymupdf.Document, write: Write, anchor: PdfWidgetAnchor) -> _Probe:
    page = _page(doc, anchor.page)
    targets = [w for w in widgets_of(page) if w.field_name == anchor.name]
    if not targets:
        msg = f"Form field '{anchor.name}' was not found."
        raise PdfRenderError(msg)
    rect = pymupdf.Rect(targets[0].rect)

    if anchor.widget_type in ("checkbox", "radio"):
        if not isinstance(write, CheckWrite):
            msg = "Checkbox fields can only be checked."
            raise PdfRenderError(msg)
        for widget in targets:
            on = widget.on_state()
            if anchor.widget_type == "checkbox" or str(on) == anchor.on_state:
                widget.field_value = on if on not in (None, False) else True
                widget.update()
                rect = pymupdf.Rect(widget.rect)
                break
        else:
            msg = "Form option was not found."
            raise PdfRenderError(msg)
        return _Probe(
            write.field_id,
            anchor.page,
            "widget",
            rect,
            anchor.on_state or "",
            anchor.name,
            anchor.widget_type,
        )

    if not isinstance(write, TextWrite):
        msg = "Only text can be written into this form field."
        raise PdfRenderError(msg)
    widget = targets[0]
    if anchor.widget_type == "choice":
        allowed = [
            str(v[0] if isinstance(v, list | tuple) else v) for v in widget.choice_values or []
        ]
        if allowed and write.text not in allowed:
            msg = f"'{write.text}' is not one of the form's options."
            raise PdfRenderError(msg)
    widget.field_value = write.text
    widget.update()
    return _Probe(
        write.field_id, anchor.page, "widget", rect, write.text, anchor.name, anchor.widget_type
    )


def _verify(data: bytes, probes: list[_Probe]) -> list[VerificationIssue]:
    issues: list[VerificationIssue] = []
    doc = pymupdf.open(stream=data, filetype="pdf")
    try:
        for probe in probes:
            page = doc[probe.page]
            if probe.kind == "widget":
                found = [w for w in widgets_of(page) if w.field_name == probe.widget_name]
                ok = False
                for w in found:
                    if probe.widget_type in ("checkbox", "radio"):
                        on = w.on_state()
                        ok = ok or (
                            w.field_value not in (None, False, "Off", "")
                            and (probe.widget_type == "checkbox" or str(on) == probe.expected)
                            and str(w.field_value) == str(on)
                        )
                    else:
                        ok = ok or _normalize(str(w.field_value or "")) == _normalize(
                            probe.expected
                        )
                if not ok:
                    issues.append(
                        VerificationIssue(field_id=probe.field_id, message="Form value is wrong.")
                    )
                continue
            clip = adjust(probe.rect, -2, -14, 2, 4)
            if probe.kind == "image":
                hits = [
                    i
                    for i in page.get_image_info()
                    if pymupdf.Rect(i["bbox"]).intersects(probe.rect)
                ]
                if not hits:
                    issues.append(
                        VerificationIssue(field_id=probe.field_id, message="Image is missing.")
                    )
                continue
            actual = str(page.get_text("text", clip=clip))
            if _normalize(probe.expected) not in _normalize(actual):
                issues.append(
                    VerificationIssue(
                        field_id=probe.field_id, message="Value is not where it belongs."
                    )
                )
    finally:
        doc.close()
    return issues
