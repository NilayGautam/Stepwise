"""Write values into a DOCX at their anchors, then verify the saved result.

Design rules (see spec/Mission.md principles 1 and 2):
- Every anchor is resolved to an XML element before anything is mutated.
- Writes inherit the surrounding document's formatting.
- Nothing Stepwise-specific is added to the file: no custom properties, comments, or styles.
- Verification re-opens the saved bytes and checks each value at its element.
"""

from __future__ import annotations

import copy
import io
import re
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal, cast

import docx
from docx.document import Document as DocxDocument
from docx.oxml.text.paragraph import CT_P
from docx.shared import Emu
from docx.text.paragraph import Paragraph
from lxml import etree

from stepwise_engine.docx import ooxml
from stepwise_engine.docx.ooxml import El
from stepwise_engine.render.plan import CheckWrite, ImageWrite, RowsWrite, Write
from stepwise_engine.schema import (
    DocxAreaAnchor,
    DocxCanvasAnchor,
    DocxCellAnchor,
    DocxCheckboxAnchor,
    DocxContentControlAnchor,
    DocxInsertAfterAnchor,
    DocxLinesAnchor,
    DocxParagraphAnchor,
    DocxSpanAnchor,
    DocxTextBoxAnchor,
    VerificationIssue,
)

EMU_PER_TWIP = 635
DEFAULT_TEXT_WIDTH_EMU = int(6.5 * 914400)
CELL_PADDING_EMU = int(0.15 * 914400)
MAX_IMAGE_HEIGHT_EMU = int(4.0 * 914400)
MIN_AREA_IMAGE_HEIGHT_EMU = 914400


class DocxRenderError(Exception):
    pass


@dataclass
class _Probe:
    field_id: str
    check: Literal["text", "checked", "image"]
    el: El
    expected: str = ""
    path: str = ""


def _normalize(text: str) -> str:
    return " ".join(text.replace("\u00a0", " ").split())


def render_docx(original: bytes, writes: Sequence[Write]) -> tuple[bytes, list[VerificationIssue]]:
    document: DocxDocument = docx.Document(io.BytesIO(original))
    body = ooxml.document_body(document)
    probes: list[_Probe] = []
    issues: list[VerificationIssue] = []

    # Resolve every anchor up front, so mutations never invalidate later lookups.
    resolved: list[tuple[Write, El]] = []
    extras: dict[int, list[El]] = {}
    grow: list[tuple[RowsWrite, El]] = []
    for write in writes:
        if isinstance(write, RowsWrite):
            try:
                tbl = ooxml.resolve_path(body, write.anchor.table)
                grow.append((write, ooxml.table_rows(tbl)[write.anchor.row]))
            except (KeyError, ValueError, IndexError) as exc:
                issues.append(VerificationIssue(field_id=write.field_id, message=f"Anchor: {exc}"))
            continue
        try:
            el = _resolve(body, write)
            if isinstance(write.anchor, DocxLinesAnchor | DocxAreaAnchor):
                extras[id(write)] = [ooxml.resolve_path(body, p) for p in write.anchor.blocks[1:]]
            resolved.append((write, el))
        except (KeyError, ValueError, IndexError) as exc:
            issues.append(VerificationIssue(field_id=write.field_id, message=f"Anchor: {exc}"))

    # A value written inside a shape's modern copy makes its old-style copy stale: drop it so
    # every reader shows the answer. Every anchor is already resolved, so nothing shifts.
    for _, el in resolved:
        ooxml.drop_vml_copy(el)

    # Writes inside one paragraph go right-to-left so earlier offsets stay valid.
    by_paragraph: dict[int, list[tuple[Write, El]]] = defaultdict(list)
    others: list[tuple[Write, El]] = []
    for write, el in resolved:
        if isinstance(write.anchor, DocxSpanAnchor | DocxCheckboxAnchor):
            by_paragraph[id(el)].append((write, el))
        else:
            others.append((write, el))

    # New table rows go in after every other anchor was found, so they shift nothing.
    for write, base_row in grow:
        probes.extend(_add_rows(write, base_row))

    for group in by_paragraph.values():
        group.sort(key=lambda we: _offset(we[0]), reverse=True)
        for write, el in group:
            probes.extend(_apply(document, write, el, extras.get(id(write), [])))
    for write, el in others:
        probes.extend(_apply(document, write, el, extras.get(id(write), [])))

    for probe in probes:
        probe.path = ooxml.element_path(body, probe.el)

    props = document.core_properties
    props.modified = datetime.now(UTC).replace(microsecond=0)
    props.revision = (props.revision or 0) + 1

    out = io.BytesIO()
    document.save(out)
    data = out.getvalue()
    issues.extend(_verify(data, probes))
    return data, issues


def _offset(write: Write) -> int:
    anchor = write.anchor
    if isinstance(anchor, DocxSpanAnchor):
        return anchor.start
    if isinstance(anchor, DocxCheckboxAnchor):
        return anchor.offset
    return 0


def _resolve(body: El, write: Write) -> El:
    anchor = write.anchor
    match anchor:
        case (
            DocxSpanAnchor(block=path)
            | DocxParagraphAnchor(block=path)
            | DocxInsertAfterAnchor(block=path)
            | DocxCheckboxAnchor(block=path)
        ):
            el = ooxml.resolve_path(body, path)
            if el.tag != ooxml.P:
                msg = "anchor is not a paragraph"
                raise ValueError(msg)
            return el
        case DocxLinesAnchor(blocks=paths) | DocxAreaAnchor(blocks=paths):
            el = ooxml.resolve_path(body, paths[0])
            if el.tag != ooxml.P:
                msg = "anchor is not a paragraph"
                raise ValueError(msg)
            return el
        case DocxTextBoxAnchor(path=path):
            el = ooxml.resolve_path(body, path)
            if el.tag != ooxml.TXBX_CONTENT:
                msg = "anchor is not a text box"
                raise ValueError(msg)
            return el
        case DocxCanvasAnchor(path=path):
            el = ooxml.resolve_path(body, path)
            if el.tag != ooxml.DRAWING or not any(True for _ in el.iter(ooxml.WPC)):
                msg = "anchor is not a drawing canvas"
                raise ValueError(msg)
            return el
        case DocxCellAnchor(table=path, row=row, col=col):
            tbl = ooxml.resolve_path(body, path)
            return ooxml.cell_at(tbl, row, col)
        case DocxContentControlAnchor(path=path):
            el = ooxml.resolve_path(body, path)
            if el.tag != ooxml.SDT:
                msg = "anchor is not a content control"
                raise ValueError(msg)
            return el
        case _:
            msg = f"{anchor.kind} is not a DOCX anchor"
            raise ValueError(msg)


def _apply(document: DocxDocument, write: Write, el: El, extras: list[El]) -> list[_Probe]:
    anchor = write.anchor
    if isinstance(write, CheckWrite):
        if not isinstance(anchor, DocxCheckboxAnchor):
            msg = f"cannot check a {anchor.kind}"
            raise DocxRenderError(msg)
        node = _check(el, anchor.offset)
        return [_Probe(write.field_id, "checked", node)]

    if isinstance(write, ImageWrite):
        return [_insert_image(document, write, el, extras)]

    if isinstance(write, RowsWrite):
        msg = "table rows are added before other writes"
        raise DocxRenderError(msg)

    text = write.text
    match anchor:
        case DocxSpanAnchor(start=start, end=end):
            inline = text if write.multiline else " ".join(text.split())
            runs = ooxml.isolate_runs(el, start, end)
            if not runs:
                msg = "blank has no runs"
                raise DocxRenderError(msg)
            rpr = ooxml.set_underline(ooxml.run_properties(runs[0]))
            new_run = ooxml.make_run(inline, rpr)
            runs[0].addprevious(new_run)
            for r in runs:
                r.getparent().remove(r)  # type: ignore[union-attr]
            return [_Probe(write.field_id, "text", el, inline)]

        case DocxLinesAnchor():
            first = el
            line_run = ooxml.first_text_run(first)
            rpr = ooxml.strip_emphasis(ooxml.run_properties(line_run))
            ooxml.remove_paragraph_content(first)
            first.append(ooxml.make_run(text, rpr))
            for p in extras:
                p.getparent().remove(p)  # type: ignore[union-attr]
            return [_Probe(write.field_id, "text", first, text)]

        case DocxParagraphAnchor() | DocxAreaAnchor():
            # An area keeps its other empty paragraphs, so the page layout doesn't move.
            rpr = ooxml.strip_emphasis(ooxml.paragraph_mark_rpr(el))
            ooxml.remove_paragraph_content(el)
            el.append(ooxml.make_run(text, rpr))
            return [_Probe(write.field_id, "text", el, text)]

        case DocxTextBoxAnchor():
            p = _text_box_paragraph(el)
            rpr = ooxml.strip_emphasis(ooxml.paragraph_mark_rpr(p))
            ooxml.remove_paragraph_content(p)
            p.append(ooxml.make_run(text, rpr))
            return [_Probe(write.field_id, "text", el, text)]

        case DocxCanvasAnchor():
            # An empty canvas holds nothing to keep: the answer takes its place in the line.
            run = ooxml.ancestor(el, ooxml.R)
            paragraph = ooxml.owning_paragraph(el)
            if run is None or paragraph is None:
                msg = "canvas is not in a run"
                raise DocxRenderError(msg)
            rpr = ooxml.strip_emphasis(ooxml.run_properties(run))
            run.addprevious(ooxml.make_run(text, rpr))
            run.getparent().remove(run)  # type: ignore[union-attr]
            return [_Probe(write.field_id, "text", paragraph, text)]

        case DocxInsertAfterAnchor():
            new_p = etree.Element(ooxml.P)
            ppr = el.find(ooxml.PPR)
            if ppr is not None:
                new_ppr = copy.deepcopy(ppr)
                for tag in ("numPr", "pStyle", "rPr", "keepNext", "pageBreakBefore", "outlineLvl"):
                    for child in new_ppr.findall(ooxml.w(tag)):
                        new_ppr.remove(child)
                if len(new_ppr):
                    new_p.append(new_ppr)
            rpr = ooxml.strip_emphasis(ooxml.run_properties(ooxml.first_text_run(el)))
            new_p.append(ooxml.make_run(text, rpr))
            el.addnext(new_p)
            return [_Probe(write.field_id, "text", new_p, text)]

        case DocxCellAnchor():
            paragraphs = ooxml.cell_paragraphs(el)
            p = paragraphs[0] if paragraphs else etree.SubElement(el, ooxml.P)
            rpr = ooxml.strip_emphasis(ooxml.paragraph_mark_rpr(p))
            p.append(ooxml.make_run(text, rpr))
            return [_Probe(write.field_id, "text", el, text)]

        case DocxContentControlAnchor():
            _write_content_control(el, text)
            return [_Probe(write.field_id, "text", el, text)]

        case _:
            msg = f"cannot write text to a {anchor.kind}"
            raise DocxRenderError(msg)


TRAILING_NUMBER = re.compile(r"^(.*?)(\d+)(\s*)$")


def _add_rows(write: RowsWrite, base_row: El) -> list[_Probe]:
    """Insert the student's extra rows after the table's last input row.

    Each new row is a copy of that row with its text removed, so borders, widths, shading and
    fonts match. A printed row label such as "Trial 3" continues as "Trial 4", "Trial 5".
    """
    input_cols = {col for row in write.rows for col, _ in row}
    base_cells = ooxml.row_cells(base_row)
    label = (
        ooxml.paragraph_text(ooxml.cell_paragraphs(base_cells[0])[0])
        if base_cells and 0 not in input_cols and ooxml.cell_paragraphs(base_cells[0])
        else ""
    )
    probes: list[_Probe] = []
    previous = base_row
    for i, cells in enumerate(write.rows, start=1):
        row = copy.deepcopy(base_row)
        row_cells = ooxml.row_cells(row)
        for tc in row_cells:
            paragraphs = ooxml.cell_paragraphs(tc)
            for extra in paragraphs[1:]:
                extra.getparent().remove(extra)  # type: ignore[union-attr]
            if paragraphs:
                ooxml.remove_paragraph_content(paragraphs[0])
        if label and (m := TRAILING_NUMBER.match(label)) and row_cells:
            first = ooxml.cell_paragraphs(row_cells[0])
            if first:
                text = f"{m.group(1)}{int(m.group(2)) + i}"
                rpr = ooxml.paragraph_mark_rpr(first[0])
                first[0].append(ooxml.make_run(text, rpr))
        for col, text in cells:
            if col >= len(row_cells):
                msg = f"column {col} out of range"
                raise DocxRenderError(msg)
            tc = row_cells[col]
            paragraphs = ooxml.cell_paragraphs(tc)
            p = paragraphs[0] if paragraphs else etree.SubElement(tc, ooxml.P)
            rpr = ooxml.strip_emphasis(ooxml.paragraph_mark_rpr(p))
            p.append(ooxml.make_run(text, rpr))
            probes.append(_Probe(write.field_id, "text", tc, text))
        previous.addnext(row)
        previous = row
    return probes


def _check(paragraph: El, offset: int) -> El:
    for seg in ooxml.segments(paragraph):
        if seg.start <= offset < seg.end:
            sdt = _checkbox_sdt(seg.node)
            if sdt is not None:
                return _check_sdt(sdt, seg)
            if seg.kind == "t":
                local = offset - seg.start
                text = seg.node.text or ""
                seg.node.text = text[:local] + ooxml.CHECKED_GLYPH + text[local + 1 :]
                return seg.node
            if seg.kind == "sym":
                font = (seg.node.get(ooxml.w("font")) or "").lower()
                code = (seg.node.get(ooxml.w("char")) or "").upper()
                checked = ooxml.SYMBOL_CHECKBOXES.get((font, code))
                if checked is None:
                    msg = "unknown symbol checkbox"
                    raise DocxRenderError(msg)
                seg.node.set(ooxml.w("char"), checked)
                return seg.node
    msg = "checkbox not found at offset"
    raise DocxRenderError(msg)


def _checkbox_sdt(node: El) -> El | None:
    parent = node.getparent()
    while parent is not None:
        if parent.tag == ooxml.SDT:
            pr = parent.find(ooxml.SDT_PR)
            if pr is not None and pr.find(ooxml.w14("checkbox")) is not None:
                return parent
            return None
        parent = parent.getparent()
    return None


def _check_sdt(sdt: El, seg: ooxml.Segment) -> El:
    pr = sdt.find(ooxml.SDT_PR)
    assert pr is not None
    box = pr.find(ooxml.w14("checkbox"))
    assert box is not None
    checked = box.find(ooxml.w14("checked"))
    if checked is None:
        checked = etree.SubElement(box, ooxml.w14("checked"))
    checked.set(ooxml.w14("val"), "1")
    state = box.find(ooxml.w14("checkedState"))
    glyph = ooxml.CHECKED_GLYPH
    if state is not None and state.get(ooxml.w14("val")):
        glyph = chr(int(state.get(ooxml.w14("val")) or "2612", 16))
        font = state.get(ooxml.w14("font"))
        run = seg.run
        if font and run is not None:
            rpr = run.find(ooxml.RPR)
            if rpr is None:
                rpr = etree.Element(ooxml.RPR)
                run.insert(0, rpr)
            fonts = rpr.find(ooxml.w("rFonts"))
            if fonts is None:
                fonts = etree.SubElement(rpr, ooxml.w("rFonts"))
            for attr in ("ascii", "hAnsi", "eastAsia", "cs"):
                fonts.set(ooxml.w(attr), font)
    if seg.kind == "t":
        seg.node.text = glyph
    return sdt


def _content_control_rpr(sdt: El, target: El, showing_placeholder: bool) -> El | None:
    """Formatting for text written into a content control.

    A control that still shows its placeholder carries placeholder formatting (usually grey),
    which must never leak into the answer. Use, in order: the control's own run properties,
    the formatting of the text right before the control, or the paragraph mark.
    """
    pr = sdt.find(ooxml.SDT_PR)
    own = pr.find(ooxml.RPR) if pr is not None else None
    if own is not None and len(own):
        return ooxml.strip_emphasis(copy.deepcopy(own))
    if not showing_placeholder:
        return ooxml.run_properties(next(iter(target.iter(ooxml.R)), None))
    prev = sdt.getprevious()
    while prev is not None and prev.tag != ooxml.R:
        prev = prev.getprevious()
    if prev is not None:
        return ooxml.run_properties(prev)
    paragraph = sdt.getparent()
    while paragraph is not None and paragraph.tag != ooxml.P:
        paragraph = paragraph.getparent()
    return ooxml.paragraph_mark_rpr(paragraph) if paragraph is not None else None


def _write_content_control(sdt: El, text: str) -> None:
    pr = sdt.find(ooxml.SDT_PR)
    showing_placeholder = False
    if pr is not None:
        for el in pr.findall(ooxml.w("showingPlcHdr")):
            pr.remove(el)
            showing_placeholder = True
    content = sdt.find(ooxml.SDT_CONTENT)
    if content is None:
        content = etree.SubElement(sdt, ooxml.SDT_CONTENT)

    paragraphs = [c for c in content if c.tag == ooxml.P]
    target = paragraphs[0] if paragraphs else content
    rpr = _content_control_rpr(sdt, target, showing_placeholder)
    if rpr is not None:
        for style in rpr.findall(ooxml.w("rStyle")):
            if (style.get(ooxml.w("val")) or "").lower().startswith("placeholder"):
                rpr.remove(style)
        if not len(rpr):
            rpr = None
    if paragraphs:
        for extra in paragraphs[1:]:
            content.remove(extra)
        ooxml.remove_paragraph_content(target)
    else:
        for child in list(content):
            content.remove(child)
    target.append(ooxml.make_run(text, rpr))


def _available_width_emu(document: DocxDocument, container: El) -> int:
    if container.tag == ooxml.TC:
        tcw = container.find(f"{ooxml.w('tcPr')}/{ooxml.w('tcW')}")
        if tcw is not None and tcw.get(ooxml.w("type")) in (None, "dxa"):
            val = tcw.get(ooxml.w("w"))
            if val and val.isdigit() and int(val) > 0:
                return max(int(val) * EMU_PER_TWIP - CELL_PADDING_EMU, 914400 // 2)
    section = document.sections[-1]
    if section.page_width and section.left_margin is not None and section.right_margin is not None:
        width = int(section.page_width - section.left_margin - section.right_margin)
    else:
        width = DEFAULT_TEXT_WIDTH_EMU
    if container.tag == ooxml.P:
        # Inside the paragraph's own indents (and so inside a bordered box).
        width -= ooxml.paragraph_indent_emu(container) + CELL_PADDING_EMU // 2
    return max(width, 914400 // 2)


def _text_box_paragraph(txbx: El) -> El:
    """The text box's first paragraph, with any other empty ones removed."""
    paragraphs = ooxml.text_box_paragraphs(txbx)
    if not paragraphs:
        return etree.SubElement(txbx, ooxml.P)
    for extra in paragraphs[1:]:
        if not ooxml.paragraph_text(extra).strip():
            extra.getparent().remove(extra)  # type: ignore[union-attr]
    return paragraphs[0]


def _fit(width: int, height: int, box_w: int, box_h: int) -> tuple[int, int]:
    """The largest size with the image's proportions that fits in the box."""
    scale = min(box_w / max(width, 1), box_h / max(height, 1))
    return max(int(width * scale), 1), max(int(height * scale), 1)


def _add_picture(
    document: DocxDocument, p_el: El, write: ImageWrite, size: tuple[int, int]
) -> None:
    paragraph = Paragraph(cast("CT_P", p_el), cast("Any", document)._body)
    paragraph.add_run().add_picture(io.BytesIO(write.data), width=Emu(size[0]), height=Emu(size[1]))


def _image_in_text_box(document: DocxDocument, write: ImageWrite, txbx: El) -> _Probe:
    room = ooxml.text_box_inner_emu(txbx)
    if room is None:
        msg = "the text box has no size"
        raise DocxRenderError(msg)
    p = _text_box_paragraph(txbx)
    ooxml.remove_paragraph_content(p)
    _add_picture(document, p, write, _fit(write.width, write.height, *room))
    return _Probe(write.field_id, "image", txbx)


def _image_in_canvas(document: DocxDocument, write: ImageWrite, drawing: El) -> _Probe:
    """Put the picture where the canvas was, at the canvas's place and within its size."""
    container = next((c for c in drawing if c.tag in (ooxml.WP_INLINE, ooxml.WP_ANCHOR)), None)
    size = ooxml.extent_emu(container) if container is not None else None
    if container is None or size is None:
        msg = "the drawing canvas has no size"
        raise DocxRenderError(msg)
    width, height = _fit(write.width, write.height, *size)
    inline = cast("Any", document).part.new_pic_inline(
        io.BytesIO(write.data), Emu(width), Emu(height)
    )
    if container.tag == ooxml.WP_INLINE:
        drawing.replace(container, inline)
    else:
        # A floating canvas keeps its position and wrapping; only its contents change.
        old_graphic = container.find(ooxml.A_GRAPHIC)
        new_graphic = inline.find(ooxml.A_GRAPHIC)
        extent = container.find(ooxml.WP_EXTENT)
        if old_graphic is None or new_graphic is None or extent is None:
            msg = "the drawing canvas has no graphic"
            raise DocxRenderError(msg)
        container.replace(old_graphic, new_graphic)
        extent.set("cx", str(width))
        extent.set("cy", str(height))
    return _Probe(write.field_id, "image", drawing)


def _image_in_area(
    document: DocxDocument, write: ImageWrite, first: El, extras: list[El]
) -> _Probe:
    """A picture in the area's first paragraph, about as tall as the area.

    The area's other empty paragraphs are removed as far as the picture fills them, so the page
    keeps roughly its layout; the last one stays, closing a bordered box and the spacing below.
    """
    area = [first, *extras]
    area_height = sum(ooxml.paragraph_height_emu(p) for p in area)
    box_w = _available_width_emu(document, first)
    box_h = min(max(area_height, MIN_AREA_IMAGE_HEIGHT_EMU), MAX_IMAGE_HEIGHT_EMU)
    size = _fit(write.width, write.height, box_w, box_h)
    ooxml.remove_paragraph_content(first)
    _add_picture(document, first, write, size)
    filled = ooxml.paragraph_height_emu(first)
    for p in extras[:-1]:
        if filled >= size[1]:
            break
        filled += ooxml.paragraph_height_emu(p)
        p.getparent().remove(p)  # type: ignore[union-attr]
    return _Probe(write.field_id, "image", first)


def _insert_image(document: DocxDocument, write: ImageWrite, el: El, extras: list[El]) -> _Probe:
    anchor = write.anchor
    if isinstance(anchor, DocxTextBoxAnchor):
        return _image_in_text_box(document, write, el)
    if isinstance(anchor, DocxCanvasAnchor):
        return _image_in_canvas(document, write, el)
    if isinstance(anchor, DocxAreaAnchor):
        return _image_in_area(document, write, el, extras)
    if isinstance(anchor, DocxCellAnchor):
        paragraphs = ooxml.cell_paragraphs(el)
        p_el = paragraphs[0] if paragraphs else etree.SubElement(el, ooxml.P)
        container = el
    elif isinstance(anchor, DocxParagraphAnchor):
        p_el, container = el, el
    elif isinstance(anchor, DocxInsertAfterAnchor):
        p_el = etree.Element(ooxml.P)
        el.addnext(p_el)
        container = p_el
    elif isinstance(anchor, DocxLinesAnchor):
        for extra in extras:
            extra.getparent().remove(extra)  # type: ignore[union-attr]
        ooxml.remove_paragraph_content(el)
        p_el, container = el, el
    else:
        msg = f"cannot place an image at a {anchor.kind}"
        raise DocxRenderError(msg)

    max_width = _available_width_emu(document, container)
    _add_picture(
        document, p_el, write, _fit(write.width, write.height, max_width, MAX_IMAGE_HEIGHT_EMU)
    )
    return _Probe(write.field_id, "image", container)


def _verify(data: bytes, probes: list[_Probe]) -> list[VerificationIssue]:
    issues: list[VerificationIssue] = []
    document = docx.Document(io.BytesIO(data))
    body = ooxml.document_body(document)
    for probe in probes:
        try:
            el = ooxml.resolve_path(body, probe.path)
        except KeyError:
            issues.append(VerificationIssue(field_id=probe.field_id, message="Value went missing."))
            continue
        if probe.check == "text":
            if el.tag == ooxml.P:
                actual = ooxml.paragraph_text(el)
            elif el.tag == ooxml.TC:
                actual = ooxml.cell_text(el)
            else:
                actual = "".join(t.text or "" for t in el.iter(ooxml.T))
            if _normalize(probe.expected) not in _normalize(actual):
                issues.append(
                    VerificationIssue(
                        field_id=probe.field_id, message="Value is not where it belongs."
                    )
                )
        elif probe.check == "checked":
            if not _is_checked(el):
                issues.append(
                    VerificationIssue(field_id=probe.field_id, message="Checkbox is not checked.")
                )
        elif not any(True for _ in el.iter(ooxml.A_BLIP)):
            # The picture itself (a blip), not just any drawing: a canvas is a drawing too.
            issues.append(VerificationIssue(field_id=probe.field_id, message="Image is missing."))
    return issues


def _is_checked(el: El) -> bool:
    if el.tag == ooxml.SDT:
        checked = el.find(f"{ooxml.SDT_PR}/{ooxml.w14('checkbox')}/{ooxml.w14('checked')}")
        return checked is not None and checked.get(ooxml.w14("val")) in ("1", "true")
    if el.tag == ooxml.T:
        return ooxml.CHECKED_GLYPH in (el.text or "")
    if el.tag == ooxml.SYM:
        font = (el.get(ooxml.w("font")) or "").lower()
        code = (el.get(ooxml.w("char")) or "").upper()
        return (font, code) in ooxml.SYMBOL_CHECKED
    return False
