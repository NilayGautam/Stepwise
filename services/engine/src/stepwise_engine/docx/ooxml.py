"""Low-level OOXML helpers shared by DOCX ingest, render, and verify.

The central idea is the *paragraph text model*: a paragraph's visible text as one string,
with every character mapped back to the XML node it came from. Ingest computes candidate
offsets against this model; render and verify resolve the same offsets back to XML.
"""

from __future__ import annotations

import copy
import re
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any, Literal, cast

from lxml import etree

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
W14_NS = "http://schemas.microsoft.com/office/word/2010/wordml"
XML_NS = "http://www.w3.org/XML/1998/namespace"

type El = etree._Element  # pyright: ignore[reportPrivateUsage]


def document_body(document: object) -> El:
    """The w:body element of a python-docx Document (its type hints are looser than the API)."""
    return cast("El", cast("Any", document).element.body)


def w(tag: str) -> str:
    return f"{{{W_NS}}}{tag}"


def w14(tag: str) -> str:
    return f"{{{W14_NS}}}{tag}"


P, R, T, TAB, BR, CR, SYM = w("p"), w("r"), w("t"), w("tab"), w("br"), w("cr"), w("sym")
TBL, TR, TC, SDT, SDT_CONTENT, SDT_PR = (
    w("tbl"),
    w("tr"),
    w("tc"),
    w("sdt"),
    w("sdtContent"),
    w("sdtPr"),
)
PPR, RPR, DEL, DEL_TEXT, HYPERLINK, INS = (
    w("pPr"),
    w("rPr"),
    w("del"),
    w("delText"),
    w("hyperlink"),
    w("ins"),
)
NO_BREAK_HYPHEN = w("noBreakHyphen")

# Elements whose descendants are not part of the paragraph's own text flow.
_SKIP_SUBTREES = {
    DEL,
    w("drawing"),
    w("pict"),
    w("object"),
    "{http://schemas.openxmlformats.org/markup-compatibility/2006}AlternateContent",
    w("fldChar"),
    w("instrText"),
    w("footnoteReference"),
    w("endnoteReference"),
    PPR,
    RPR,
    SDT_PR,
}

UNCHECKED_GLYPHS = {"☐", "□", "❏", "❑"}
CHECKED_GLYPH = "☒"

# (font, char code) for symbol-font checkboxes, unchecked -> checked.
SYMBOL_CHECKBOXES: dict[tuple[str, str], str] = {
    ("wingdings", "F0A8"): "F0FD",
    ("wingdings", "F06F"): "F0FD",
    ("wingdings", "F071"): "F0FD",
    ("wingdings 2", "F0A3"): "F054",
    ("wingdings 2", "F02A"): "F054",
}
SYMBOL_CHECKED: set[tuple[str, str]] = {("wingdings", "F0FD"), ("wingdings 2", "F054")}


@dataclass
class Segment:
    """One piece of a paragraph's text, tied to the node that produced it."""

    node: El
    kind: Literal["t", "tab", "br", "sym", "hyphen"]
    text: str
    start: int

    @property
    def end(self) -> int:
        return self.start + len(self.text)

    @property
    def run(self) -> El | None:
        parent = self.node.getparent()
        return parent if parent is not None and parent.tag == R else None


def _sym_char(node: El) -> str:
    font = (node.get(w("font")) or "").lower()
    code = (node.get(w("char")) or "").upper()
    if (font, code) in SYMBOL_CHECKBOXES:
        return "☐"
    if (font, code) in SYMBOL_CHECKED:
        return CHECKED_GLYPH
    return "￼"


def segments(paragraph: El) -> list[Segment]:
    """Return the paragraph text model as ordered segments."""
    out: list[Segment] = []
    pos = 0

    def visit(node: El) -> None:
        nonlocal pos
        for child in node:
            tag = child.tag
            if not isinstance(tag, str) or tag in _SKIP_SUBTREES:
                continue
            if tag == P:
                # Nested paragraphs (text boxes) are not part of this paragraph.
                continue
            seg: Segment | None = None
            if tag == T:
                seg = Segment(child, "t", child.text or "", pos)
            elif tag == TAB:
                # Tab stops live under w:pPr, which is skipped, so this is a run-level tab.
                seg = Segment(child, "tab", "\t", pos)
            elif tag in (BR, CR):
                seg = Segment(child, "br", "\n", pos)
            elif tag == SYM:
                seg = Segment(child, "sym", _sym_char(child), pos)
            elif tag == NO_BREAK_HYPHEN:
                seg = Segment(child, "hyphen", "-", pos)
            if seg is not None:
                if seg.text:
                    out.append(seg)
                    pos += len(seg.text)
                continue
            visit(child)

    visit(paragraph)
    return out


def paragraph_text(paragraph: El) -> str:
    return "".join(s.text for s in segments(paragraph))


# ---------------------------------------------------------------------------
# Element paths
# ---------------------------------------------------------------------------


def element_path(root: El, el: El) -> str:
    """Dotted child-index path from ``root`` down to ``el``."""
    parts: list[str] = []
    node = el
    while node is not root:
        parent = node.getparent()
        if parent is None:
            msg = "element is not inside root"
            raise ValueError(msg)
        parts.append(str(list(parent).index(node)))
        node = parent
    return ".".join(reversed(parts))


def resolve_path(root: El, path: str) -> El:
    node = root
    for part in path.split("."):
        children = list(node)
        idx = int(part)
        if idx >= len(children):
            msg = f"path {path} does not exist"
            raise KeyError(msg)
        node = children[idx]
    return node


# ---------------------------------------------------------------------------
# Block iteration
# ---------------------------------------------------------------------------


@dataclass
class BlockRef:
    el: El
    kind: Literal["p", "tbl"]
    in_table: bool


def iter_body_blocks(container: El, *, in_table: bool = False) -> Iterator[BlockRef]:
    """Yield paragraphs and tables in reading order, descending into block content controls."""
    for child in container:
        tag = child.tag
        if tag == P:
            yield BlockRef(child, "p", in_table)
        elif tag == TBL:
            yield BlockRef(child, "tbl", in_table)
        elif tag == SDT:
            content = child.find(SDT_CONTENT)
            if content is not None:
                yield from iter_body_blocks(content, in_table=in_table)
        elif tag in (INS,):
            yield from iter_body_blocks(child, in_table=in_table)


@dataclass
class CellRef:
    el: El
    row: int
    col: int
    continuation: bool  # vertically merged continuation cell


def table_rows(tbl: El) -> list[El]:
    rows: list[El] = []
    for child in tbl:
        if child.tag == TR:
            rows.append(child)
        elif child.tag == SDT:
            content = child.find(SDT_CONTENT)
            if content is not None:
                rows.extend(c for c in content if c.tag == TR)
    return rows


def row_cells(tr: El) -> list[El]:
    cells: list[El] = []
    for child in tr:
        if child.tag == TC:
            cells.append(child)
        elif child.tag == SDT:
            content = child.find(SDT_CONTENT)
            if content is not None:
                cells.extend(c for c in content if c.tag == TC)
    return cells


def table_cells(tbl: El) -> list[CellRef]:
    out: list[CellRef] = []
    for r, tr in enumerate(table_rows(tbl)):
        for c, tc in enumerate(row_cells(tr)):
            vmerge = tc.find(f"{w('tcPr')}/{w('vMerge')}")
            continuation = vmerge is not None and vmerge.get(w("val")) in (None, "continue")
            out.append(CellRef(tc, r, c, continuation))
    return out


def cell_at(tbl: El, row: int, col: int) -> El:
    rows = table_rows(tbl)
    if row >= len(rows):
        msg = f"row {row} out of range"
        raise KeyError(msg)
    cells = row_cells(rows[row])
    if col >= len(cells):
        msg = f"col {col} out of range"
        raise KeyError(msg)
    return cells[col]


def cell_paragraphs(tc: El) -> list[El]:
    return [b.el for b in iter_body_blocks(tc, in_table=True) if b.kind == "p"]


def cell_text(tc: El) -> str:
    parts: list[str] = []
    for b in iter_body_blocks(tc, in_table=True):
        if b.kind == "p":
            parts.append(paragraph_text(b.el))
        else:
            parts.append(" ".join(cell_text(c.el) for c in table_cells(b.el)))
    return "\n".join(parts).strip()


def row_height_twips(tr: El) -> int | None:
    h = tr.find(f"{w('trPr')}/{w('trHeight')}")
    if h is None:
        return None
    val = h.get(w("val"))
    return int(val) if val and val.isdigit() else None


# ---------------------------------------------------------------------------
# Mutation helpers
# ---------------------------------------------------------------------------


def make_t(text: str) -> El:
    t = etree.Element(T)
    t.text = text
    if text != text.strip() or "  " in text:
        t.set(f"{{{XML_NS}}}space", "preserve")
    return t


def make_run(text: str, rpr: El | None) -> El:
    """A run with ``text``; newlines become line breaks."""
    run = etree.Element(R)
    if rpr is not None:
        run.append(copy.deepcopy(rpr))
    lines = text.split("\n")
    for i, line in enumerate(lines):
        if i > 0:
            run.append(etree.Element(BR))
        if line:
            run.append(make_t(line))
    return run


def _split_t(t: El, offset: int) -> El:
    """Split a w:t at ``offset``; return the new second-half node inserted after it."""
    text = t.text or ""
    second = make_t(text[offset:])
    head = text[:offset]
    t.text = head
    if head != head.strip():
        t.set(f"{{{XML_NS}}}space", "preserve")
    t.addnext(second)
    return second


def _split_run_before(run: El, child: El) -> El:
    """Move ``child`` and everything after it into a new run with the same properties."""
    new_run = etree.Element(R)
    rpr = run.find(RPR)
    if rpr is not None:
        new_run.append(copy.deepcopy(rpr))
    moving = False
    for c in list(run):
        if c is child:
            moving = True
        if moving:
            new_run.append(c)
    run.addnext(new_run)
    return new_run


def isolate_runs(paragraph: El, start: int, end: int) -> list[El]:
    """Split runs so that [start, end) is covered by whole runs; return those runs in order."""

    def boundary(offset: int) -> None:
        for seg in segments(paragraph):
            if seg.start < offset < seg.end:
                if seg.kind != "t":
                    return
                second = _split_t(seg.node, offset - seg.start)
                run = seg.run
                if run is not None:
                    _split_run_before(run, second)
                return
            if seg.start == offset:
                run = seg.run
                if run is not None:
                    first_content = next(
                        (c for c in run if isinstance(c.tag, str) and c.tag != RPR), None
                    )
                    if first_content is not seg.node:
                        _split_run_before(run, seg.node)
                return

    boundary(start)
    boundary(end)
    runs: list[El] = []
    for seg in segments(paragraph):
        if seg.start >= start and seg.end <= end:
            run = seg.run
            if run is not None and run not in runs:
                runs.append(run)
    return runs


def run_properties(run: El | None) -> El | None:
    if run is None:
        return None
    rpr = run.find(RPR)
    return copy.deepcopy(rpr) if rpr is not None else None


def paragraph_mark_rpr(paragraph: El) -> El | None:
    """Run properties of the paragraph mark, converted to a w:rPr usable on a run."""
    ppr = paragraph.find(PPR)
    if ppr is None:
        return None
    mark = ppr.find(RPR)
    if mark is None:
        return None
    rpr = copy.deepcopy(mark)
    for tag in ("ins", "del", "moveFrom", "moveTo", "rPrChange"):
        for el in rpr.findall(w(tag)):
            rpr.remove(el)
    return rpr if len(rpr) else None


def strip_emphasis(rpr: El | None) -> El | None:
    """Remove bold, italic, underline, caps, and highlight so answers read as plain text."""
    if rpr is None:
        return None
    for tag in ("b", "bCs", "i", "iCs", "u", "caps", "smallCaps", "highlight", "rStyle", "shd"):
        for el in rpr.findall(w(tag)):
            rpr.remove(el)
    return rpr if len(rpr) else None


def set_underline(rpr: El | None) -> El:
    rpr = rpr if rpr is not None else etree.Element(RPR)
    for el in rpr.findall(w("u")):
        rpr.remove(el)
    u = etree.Element(w("u"))
    u.set(w("val"), "single")
    # Keep schema order loosely: w:u comes after w:sz/w:szCs etc. Word tolerates order here,
    # but we insert before color-independent trailing elements for cleanliness.
    rpr.append(u)
    return rpr


def first_text_run(paragraph: El) -> El | None:
    for seg in segments(paragraph):
        if seg.kind == "t" and seg.text.strip() and seg.run is not None:
            return seg.run
    return None


def remove_paragraph_content(paragraph: El) -> None:
    """Remove all runs and inline content, keeping paragraph properties."""
    for child in list(paragraph):
        if child.tag != PPR:
            paragraph.remove(child)


# ---------------------------------------------------------------------------
# Drawing areas: text boxes, canvases, bordered paragraphs
# ---------------------------------------------------------------------------

MC_NS = "http://schemas.openxmlformats.org/markup-compatibility/2006"
WP_NS = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
WPS_NS = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape"
WPC_NS = "http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas"
V_NS = "urn:schemas-microsoft-com:vml"

TXBX_CONTENT = w("txbxContent")
DRAWING = w("drawing")
ALTERNATE = f"{{{MC_NS}}}AlternateContent"
MC_CHOICE = f"{{{MC_NS}}}Choice"
MC_FALLBACK = f"{{{MC_NS}}}Fallback"
WP_INLINE = f"{{{WP_NS}}}inline"
WP_ANCHOR = f"{{{WP_NS}}}anchor"
WP_EXTENT = f"{{{WP_NS}}}extent"
A_GRAPHIC = f"{{{A_NS}}}graphic"
A_GRAPHIC_DATA = f"{{{A_NS}}}graphicData"
A_BLIP = f"{{{A_NS}}}blip"
WPC = f"{{{WPC_NS}}}wpc"
WPS_BODY_PR = f"{{{WPS_NS}}}bodyPr"
WPS_SP_PR = f"{{{WPS_NS}}}spPr"
EMU_PER_PT = 12700
EMU_PER_TWIP_ = 635
_LENGTH = re.compile(r"^(-?\d+(?:\.\d+)?)([a-z]*)$", re.IGNORECASE)

# DrawingML text box insets when the box doesn't set its own (ECMA-376 21.1.2.1.1).
DEFAULT_INSET_LR = 91440
DEFAULT_INSET_TB = 45720


def ancestor(el: El, tag: str, stop: El | None = None) -> El | None:
    """The nearest ancestor with ``tag``, not looking above ``stop``."""
    node = el.getparent()
    while node is not None and node is not stop:
        if node.tag == tag:
            return node
        node = node.getparent()
    return None


def owning_paragraph(el: El) -> El | None:
    return ancestor(el, P)


def in_text_box(el: El, paragraph: El) -> bool:
    """True if ``el`` sits inside a text box hosted by ``paragraph`` (not in its own text)."""
    return ancestor(el, TXBX_CONTENT, stop=paragraph) is not None


def _has_modern_twin(el: El) -> bool:
    """True if ``el`` is in the VML fallback of a shape that also has a DrawingML version."""
    fallback = ancestor(el, MC_FALLBACK)
    if fallback is None:
        return False
    alternate = fallback.getparent()
    tag = el.tag if isinstance(el.tag, str) else None
    return (
        alternate is not None
        and tag is not None
        and any(True for c in alternate.iterchildren(MC_CHOICE) for _ in c.iter(tag))
    )


def text_boxes(paragraph: El) -> list[El]:
    """The w:txbxContent elements hosted directly by ``paragraph``, one per text box.

    Word stores most shapes twice (DrawingML in mc:Choice, VML in mc:Fallback); only the modern
    copy is returned, so each box counts once. Boxes nested inside other boxes belong to the
    paragraph that hosts them.
    """
    return [
        tx
        for tx in paragraph.iter(TXBX_CONTENT)
        if owning_paragraph(tx) is paragraph and not _has_modern_twin(tx)
    ]


def text_box_paragraphs(txbx: El) -> list[El]:
    return [b.el for b in iter_body_blocks(txbx) if b.kind == "p"]


def is_empty_container(container: El) -> bool:
    """No visible text, no picture, and no table inside a text box or cell-like container."""
    if any(True for _ in container.iter(TBL, A_BLIP, f"{{{V_NS}}}imagedata")):
        return False
    return all(not paragraph_text(p).strip() for p in text_box_paragraphs(container))


def canvases(paragraph: El) -> list[El]:
    """The w:drawing elements hosted by ``paragraph`` whose graphic is a drawing canvas."""
    out: list[El] = []
    for drawing in paragraph.iter(DRAWING):
        if owning_paragraph(drawing) is not paragraph or _has_modern_twin(drawing):
            continue
        if any(True for _ in drawing.iter(WPC)):
            out.append(drawing)
    return out


def canvas_is_empty(drawing: El) -> bool:
    """A canvas with no shapes, pictures, or text: only its background and frame."""
    for wpc in drawing.iter(WPC):
        for child in wpc:
            if not isinstance(child.tag, str):
                continue
            local = child.tag.rsplit("}", 1)[-1]
            if local not in ("bg", "whole"):
                return False
    return True


def shape_container(el: El) -> El | None:
    """The wp:inline or wp:anchor that places the shape containing ``el``."""
    node: El | None = el if el.tag in (WP_INLINE, WP_ANCHOR) else el.getparent()
    while node is not None:
        if node.tag in (WP_INLINE, WP_ANCHOR):
            return node
        if node.tag == P:
            return None
        node = node.getparent()
    return None


def extent_emu(container: El) -> tuple[int, int] | None:
    ext = container.find(WP_EXTENT)
    if ext is None:
        return None
    try:
        cx, cy = int(ext.get("cx", "0")), int(ext.get("cy", "0"))
    except ValueError:
        return None
    return (cx, cy) if cx > 0 and cy > 0 else None


def _vml_length_emu(value: str) -> int | None:
    m = _LENGTH.match(value.strip())
    if not m:
        return None
    number, unit = float(m.group(1)), (m.group(2) or "px").lower()
    per = {"pt": 1.0, "in": 72.0, "cm": 72 / 2.54, "mm": 72 / 25.4, "px": 0.75, "pc": 12.0}
    if unit not in per:
        return None
    return int(number * per[unit] * EMU_PER_PT)


def text_box_inner_emu(txbx: El) -> tuple[int, int] | None:
    """Room inside a text box for content: its size less the text insets."""
    container = shape_container(txbx)
    if container is not None and (size := extent_emu(container)) is not None:
        body_pr = next(iter(container.iter(WPS_BODY_PR)), None)

        def inset(name: str, default: int) -> int:
            raw = body_pr.get(name) if body_pr is not None else None
            return int(raw) if raw and raw.lstrip("-").isdigit() else default

        width = size[0] - inset("lIns", DEFAULT_INSET_LR) - inset("rIns", DEFAULT_INSET_LR)
        height = size[1] - inset("tIns", DEFAULT_INSET_TB) - inset("bIns", DEFAULT_INSET_TB)
        return (max(width, 1), max(height, 1))
    # Old-style (VML) box only: its size is in the shape's CSS-like style.
    shape = txbx.getparent()
    while shape is not None and not (
        isinstance(shape.tag, str) and shape.tag.startswith(f"{{{V_NS}}}") and shape.get("style")
    ):
        shape = shape.getparent()
    if shape is None:
        return None
    parts = (part.partition(":") for part in (shape.get("style") or "").split(";"))
    style = {k.strip().lower(): v.strip() for k, _, v in parts if v}
    width = _vml_length_emu(style.get("width", ""))
    height = _vml_length_emu(style.get("height", ""))
    if not width or not height:
        return None
    return (max(width - 2 * DEFAULT_INSET_LR, 1), max(height - 2 * DEFAULT_INSET_TB, 1))


def text_box_has_outline(txbx: El) -> bool:
    """Whether the box is visible on the page: a border line or a fill."""
    container = shape_container(txbx)
    if container is None:
        shape = txbx.getparent()
        while shape is not None and not (
            isinstance(shape.tag, str) and shape.tag.startswith(f"{{{V_NS}}}")
        ):
            shape = shape.getparent()
        if shape is None:
            return True
        return shape.get("stroked", "t").lower() not in ("f", "false") or (
            shape.get("filled", "t").lower() not in ("f", "false")
        )
    sp_pr = next(iter(container.iter(WPS_SP_PR)), None)
    if sp_pr is None:
        return True
    ln = sp_pr.find(f"{{{A_NS}}}ln")
    line = ln is None or ln.find(f"{{{A_NS}}}noFill") is None
    fill = sp_pr.find(f"{{{A_NS}}}noFill") is None and any(
        sp_pr.find(f"{{{A_NS}}}{tag}") is not None
        for tag in ("solidFill", "gradFill", "pattFill", "blipFill")
    )
    # A style reference can also draw the line; treat "no ln at all" as styled, visible.
    return line or fill


def drop_vml_copy(el: El) -> None:
    """After writing inside a shape's DrawingML copy, remove its stale VML fallback."""
    choice = ancestor(el, MC_CHOICE)
    if choice is None:
        return
    alternate = choice.getparent()
    if alternate is None or alternate.tag != ALTERNATE:
        return
    for fallback in alternate.findall(MC_FALLBACK):
        alternate.remove(fallback)


_BORDER_SIDES = ("top", "left", "bottom", "right")


def _border_sides(ppr: El | None) -> set[str]:
    if ppr is None:
        return set()
    bdr = ppr.find(w("pBdr"))
    if bdr is None:
        return set()
    return {
        side
        for side in _BORDER_SIDES
        if (b := bdr.find(w(side))) is not None and b.get(w("val")) not in (None, "nil", "none")
    }


def bordered_styles(styles_root: El | None) -> dict[str, set[str]]:
    """Paragraph style id -> border sides it draws, following basedOn."""
    if styles_root is None:
        return {}
    own: dict[str, set[str]] = {}
    based: dict[str, str] = {}
    for style in styles_root.iter(w("style")):
        sid = style.get(w("styleId"))
        if not sid or style.get(w("type")) not in (None, "paragraph"):
            continue
        own[sid] = _border_sides(style.find(PPR))
        parent = style.find(w("basedOn"))
        if parent is not None and parent.get(w("val")):
            based[sid] = parent.get(w("val")) or ""
    out: dict[str, set[str]] = {}
    for sid in own:
        sides: set[str] = set()
        seen: set[str] = set()
        cur: str | None = sid
        while cur and cur not in seen and cur in own:
            seen.add(cur)
            if own[cur]:
                sides = own[cur]
                break
            cur = based.get(cur)
        if sides:
            out[sid] = sides
    return out


def paragraph_border_sides(paragraph: El, styles: dict[str, set[str]]) -> set[str]:
    ppr = paragraph.find(PPR)
    sides = _border_sides(ppr)
    if sides or ppr is None:
        return sides
    style = ppr.find(w("pStyle"))
    return styles.get(style.get(w("val")) or "", set()) if style is not None else set()


def is_framed(paragraph: El) -> bool:
    ppr = paragraph.find(PPR)
    return ppr is not None and ppr.find(w("framePr")) is not None


def paragraph_height_emu(paragraph: El) -> int:
    """A rough height for an empty paragraph: one line of its font plus its spacing."""
    size_pt = 11.0
    mark = paragraph_mark_rpr(paragraph)
    if mark is not None and (sz := mark.find(w("sz"))) is not None:
        val = sz.get(w("val")) or ""
        if val.isdigit():
            size_pt = int(val) / 2
    height = size_pt * 1.2 * EMU_PER_PT
    ppr = paragraph.find(PPR)
    spacing = ppr.find(w("spacing")) if ppr is not None else None
    if spacing is not None:
        for attr in ("before", "after"):
            val = spacing.get(w(attr)) or ""
            if val.isdigit():
                height += int(val) * EMU_PER_TWIP_
        line = spacing.get(w("line")) or ""
        if line.isdigit() and spacing.get(w("lineRule")) in ("exact", "atLeast"):
            height = max(height, int(line) * EMU_PER_TWIP_)
    return int(height)


def paragraph_indent_emu(paragraph: El) -> int:
    ppr = paragraph.find(PPR)
    ind = ppr.find(w("ind")) if ppr is not None else None
    if ind is None:
        return 0
    total = 0
    for attr in ("left", "start", "right", "end"):
        val = ind.get(w(attr)) or ""
        if val.isdigit():
            total += int(val) * EMU_PER_TWIP_
    return total
