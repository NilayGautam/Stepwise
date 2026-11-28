"""Deterministic PDF ingest: find every candidate input location without an LLM.

Sources of candidates, in priority order (earlier ones claim their area first):
1. AcroForm widgets (fillable PDFs).
2. Ruled tables: empty cells.
3. Underscore runs and checkbox glyphs in the text layer.
4. Drawn geometry: answer lines, small squares (checkboxes), empty boxes.
5. Empty vertical space under a question.
"""

from __future__ import annotations

import os
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from types import SimpleNamespace
from typing import Any, Literal, cast

import pymupdf

from stepwise_engine.pdf import raster
from stepwise_engine.schema import (
    Block,
    Candidate,
    CandidateKind,
    IngestResult,
    PdfCheckboxAnchor,
    PdfRegionAnchor,
    PdfWidgetAnchor,
    Rect,
    TableCell,
    TableInfo,
)

UNCHECKED_GLYPHS = {"☐", "□", "❏", "❑"}
MIN_LINE_LENGTH = 36.0
CHECKBOX_MIN, CHECKBOX_MAX = 6.0, 18.0
BOX_MIN_W, BOX_MIN_H = 60.0, 30.0
BOX_MAX_TEXT = 0.15  # share of an empty box that small printed labels may cover
GRID_CELL_MAX = 30.0  # graph-paper squares are at most about 1 cm
GRID_MIN_CELLS = 4
WRITING_BAND_MAX_INK = 0.06
SIDE_MIN = 6.0  # a stroke this long at a line's end makes it part of a drawn shape
AXIS_MIN = 30.0
MIN_TEXT_INK = 25  # ink pixels (at raster.DPI) in the smallest legible character
MIN_CELL = 8.0  # narrower than this, a table cell is a gap between rules
SPACE_MIN_GAP = 36.0  # three blank lines of body text
LINE_GROUP_MAX_PITCH = 40.0
QUESTION_START = re.compile(r"^\s*(\(?\d+[.)]|\(?[a-hA-H][.)]|Q\d+[.:)]?)\s")
QUESTION_WORDS = re.compile(
    r"\b(explain|describe|calculate|sketch|draw|record|show|compare|predict|discuss|"
    r"justify|list|identify|determine|why|how|what)\b",
    re.IGNORECASE,
)

WIDGET_TYPES: dict[int, Literal["text", "checkbox", "radio", "choice"]] = {
    pymupdf.PDF_WIDGET_TYPE_TEXT: "text",
    pymupdf.PDF_WIDGET_TYPE_CHECKBOX: "checkbox",
    pymupdf.PDF_WIDGET_TYPE_RADIOBUTTON: "radio",
    pymupdf.PDF_WIDGET_TYPE_COMBOBOX: "choice",
    pymupdf.PDF_WIDGET_TYPE_LISTBOX: "choice",
}


def widgets_of(page: pymupdf.Page) -> list[Any]:
    """Form widgets on a page (PyMuPDF types them as annotations; they are Widget objects)."""
    return list(cast("Any", page).widgets() or [])


def _rect(r: pymupdf.Rect) -> Rect:
    x0, y0, x1, y1 = float(r.x0), float(r.y0), float(r.x1), float(r.y1)
    return Rect(x0=round(x0, 2), y0=round(y0, 2), x1=round(x1, 2), y1=round(y1, 2))


def adjust(r: pymupdf.Rect, dx0: float, dy0: float, dx1: float, dy1: float) -> pymupdf.Rect:
    """Move each edge of a rectangle; positive values move left/top edges inward."""
    return pymupdf.Rect(r.x0 + dx0, r.y0 + dy0, r.x1 + dx1, r.y1 + dy1)


def _overlaps(a: pymupdf.Rect, b: pymupdf.Rect, pad: float = 0.0) -> bool:
    return not (
        a.x1 <= b.x0 - pad or b.x1 <= a.x0 - pad or a.y1 <= b.y0 - pad or b.y1 <= a.y0 - pad
    )


def _is_question_like(text: str) -> bool:
    stripped = text.strip()
    return bool(stripped) and (
        stripped.endswith("?")
        or bool(QUESTION_START.match(stripped))
        or (bool(QUESTION_WORDS.search(stripped)) and stripped.endswith((":", ".")))
    )


@dataclass
class _Char:
    c: str
    bbox: pymupdf.Rect
    origin_y: float
    size: float


@dataclass
class _Line:
    bbox: pymupdf.Rect
    chars: list[_Char]


@dataclass
class _TextBlock:
    bbox: pymupdf.Rect
    lines: list[_Line]


# Why ingest is unsure about a candidate (Candidate.doubt), in words a student understands.
DOUBT_FRAME = "This frame could be a space to draw in, or part of a figure."
DOUBT_OUTLINE = "This outlined shape could be a space to draw in, or part of a figure."
DOUBT_DOTTED = "This dotted line on a scanned page could be a blank, or part of the printed text."
DOUBT_OPEN_TABLE = (
    "Part of this table's border is missing on the scan, so it could be a printed table "
    "rather than one you fill in."
)


@dataclass
class _Pending:
    """A candidate found on a page, before ids and markers are assigned."""

    kind: CandidateKind
    anchor: PdfRegionAnchor | PdfCheckboxAnchor | PdfWidgetAnchor
    rect: pymupdf.Rect
    label: str = ""
    capacity: Literal["short", "long", "image"] = "short"
    char_span: tuple[int, int] | None = None  # (line index key, char index) for underscores
    table: str | None = None
    row: int | None = None
    col: int | None = None
    id: str = ""
    doubt: str | None = None


@dataclass
class _Ctx:
    blocks: list[Block] = field(default_factory=list)
    candidates: list[Candidate] = field(default_factory=list)
    tables: list[TableInfo] = field(default_factory=list)
    block_paths: dict[str, str] = field(default_factory=dict)
    c: int = 0
    t: int = 0

    def next_c(self) -> str:
        self.c += 1
        return f"c{self.c}"

    def next_t(self) -> str:
        self.t += 1
        return f"t{self.t}"


def _text_blocks(
    page: pymupdf.Page,
    textpage: pymupdf.TextPage | None = None,
    exclude: Sequence[pymupdf.Rect] = (),
) -> list[_TextBlock]:
    """Text lines with per-character boxes. ``textpage`` is an OCR text page for scanned pages;
    characters inside ``exclude`` (ruled grids, checkboxes) are dropped, since OCR reads their
    lines as stray letters."""
    raw: dict[str, Any] = page.get_text("rawdict", sort=True, textpage=textpage)  # type: ignore[assignment]
    out: list[_TextBlock] = []
    for b in raw.get("blocks", []):
        if b.get("type") != 0:
            continue
        lines: list[_Line] = []
        for ln in b.get("lines", []):
            chars: list[_Char] = []
            for span in ln.get("spans", []):
                size = float(span.get("size", 10.0))
                for ch in span.get("chars", []):
                    box = pymupdf.Rect(ch["bbox"])
                    if any(box.intersects(r) for r in exclude):
                        continue
                    chars.append(_Char(ch["c"], box, float(ch["origin"][1]), size))
            if chars and "".join(c.c for c in chars).strip():
                bbox = pymupdf.Rect(chars[0].bbox)
                for c in chars[1:]:
                    bbox |= c.bbox
                lines.append(_Line(bbox if exclude else pymupdf.Rect(ln["bbox"]), chars))
        if lines:
            bbox = pymupdf.Rect(lines[0].bbox)
            for ln in lines[1:]:
                bbox |= ln.bbox
            # From the visible lines: a block's own box also covers blank lines after it (Google
            # Docs exports leave them), which would hide the answer space under a question.
            out.append(_TextBlock(bbox, lines))
    return out


def _tessdata() -> str | None:
    """Tesseract's language data: TESSDATA_PREFIX, or wherever PyMuPDF finds an install."""
    found = os.environ.get("TESSDATA_PREFIX")
    if found:
        return found
    try:
        return pymupdf.get_tessdata()
    except RuntimeError:
        return None


def _ocr_region(page: pymupdf.Page, rect: pymupdf.Rect, ink: Any = None) -> str:
    """Read the text inside one ruled cell, cropped inside its borders.

    With the page's ``ink`` mask, a cell with next to no ink inside is empty without asking
    OCR, which otherwise reads specks and stray bits of a hand-ruled border as letters.
    """
    clip = adjust(rect, 2.5, 2.5, -2.5, -2.5) & page.rect
    if clip.is_empty or clip.width < 4 or clip.height < 4:
        return ""  # too small to hold a character (Tesseract only complains about it)
    if ink is not None and raster.ink_pixels(ink, adjust(rect, 4, 4, -4, -4)) < MIN_TEXT_INK:
        return ""
    # RGB: OCR of a grayscale pixmap comes back empty.
    pix = page.get_pixmap(dpi=300, clip=clip)
    single = pymupdf.open("pdf", pix.pdfocr_tobytes(language="eng", tessdata=_tessdata()))
    try:
        text = " ".join(str(single[0].get_text("text")).split())
        # No letter or digit at all: OCR reading a line or a speck, not words.
        return text if any(ch.isalnum() for ch in text) else ""
    finally:
        single.close()


def _lattices(rects: list[pymupdf.Rect]) -> tuple[list[pymupdf.Rect], list[pymupdf.Rect]]:
    """Split out graph paper: small squares tiled edge to edge. Returns the bounding box of each
    lattice, and the rects that are not part of one. Real checkboxes stand apart from each other,
    so a square that shares an edge with another square is a grid cell, not a checkbox."""
    cells = [
        i
        for i, r in enumerate(rects)
        if 3 <= r.width <= GRID_CELL_MAX
        and 3 <= r.height <= GRID_CELL_MAX
        and abs(r.width - r.height) <= 0.25 * max(r.width, r.height)
    ]
    parent = {i: i for i in cells}

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    # Bucket by rounded corner so neighbours are found without comparing every pair.
    buckets: dict[tuple[int, int], list[int]] = {}
    for i in cells:
        buckets.setdefault((round(rects[i].x0), round(rects[i].y0)), []).append(i)
    for i in cells:
        r = rects[i]
        for nx, ny in ((r.x1, r.y0), (r.x0, r.y1)):  # right and lower neighbours
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for j in buckets.get((round(nx) + dx, round(ny) + dy), []):
                        o = rects[j]
                        if abs(o.width - r.width) <= 1.5 and abs(o.height - r.height) <= 1.5:
                            parent[find(j)] = find(i)
    groups: dict[int, list[int]] = {}
    for i in cells:
        groups.setdefault(find(i), []).append(i)
    lattices: list[pymupdf.Rect] = []
    used: set[int] = set()
    for members in groups.values():
        if len(members) < GRID_MIN_CELLS:
            continue
        box = pymupdf.Rect(rects[members[0]])
        for i in members[1:]:
            box |= rects[i]
        lattices.append(box)
        used.update(members)
    return lattices, [r for i, r in enumerate(rects) if i not in used]


def _is_graph_paper(table: Any, grid: list[list[str | None]]) -> bool:
    """A ruled grid with no text and many small square cells is graph paper, not a data table."""
    if table.row_count < 6 or table.col_count < 6:
        return False
    if any((cell or "").strip() for row in grid for cell in row):
        return False
    sizes = [(c[2] - c[0], c[3] - c[1]) for row in table.rows for c in row.cells if c is not None]
    return bool(sizes) and all(w <= GRID_CELL_MAX and h <= GRID_CELL_MAX for w, h in sizes)


def _is_shape(items: list[Any]) -> bool:
    """One path with a horizontal edge and also curves or vertical strokes: an outline such as
    a rounded frame, not a set of answer lines (those are only horizontal)."""
    horizontal = curved = False
    for item in items:
        if item[0] == "c":
            curved = True
        elif item[0] == "l":
            p1, p2 = item[1], item[2]
            if abs(p1.y - p2.y) < 0.8 and abs(p2.x - p1.x) >= MIN_LINE_LENGTH:
                horizontal = True
            elif abs(p1.x - p2.x) < 0.8 and abs(p2.y - p1.y) >= SIDE_MIN:
                curved = True
    return horizontal and curved


def _corners(r: pymupdf.Rect) -> tuple[float, float, float, float]:
    return (r.x0, r.y0, r.x1, r.y1)


class _RasterTable:
    """A ruled grid on a scanned page, shaped like PyMuPDF's vector table finder result."""

    def __init__(self, page: pymupdf.Page, grid: raster.Grid) -> None:
        self._page = page
        self._grid = grid
        self._ink = raster.ink(page)
        b = grid.bbox
        self.bbox = (b.x0, b.y0, b.x1, b.y1)
        self.row_count = len(grid.ys) - 1
        self.col_count = len(grid.xs) - 1
        self.framed_sides = grid.framed_sides
        self.rows = [
            SimpleNamespace(
                cells=[
                    None if (r, c) in grid.merged else _corners(grid.cell(r, c))
                    for c in range(self.col_count)
                ]
            )
            for r in range(self.row_count)
        ]

    def extract(self) -> list[list[str]]:
        return [[self._read(r, c) for c in range(self.col_count)] for r in range(self.row_count)]

    def _read(self, r: int, c: int) -> str:
        if (r, c) in self._grid.merged:
            return ""
        rect = self._grid.cell(r, c)
        text = _ocr_region(self._page, rect, self._ink)
        if text:
            return text
        inside = adjust(rect, 4, 4, -4, -4)
        if raster.ink_fraction(self._ink, inside) > 0.03:
            return "(drawing)"  # line art inside a box of a figure, not an empty cell
        if raster.ink_pixels(self._ink, inside) >= MIN_TEXT_INK:
            # Something is printed there (OCR often cannot read a lone digit): not empty.
            return "(unreadable)"
        return ""


def ingest_pdf(data: bytes) -> IngestResult:
    doc = pymupdf.open(stream=data, filetype="pdf")
    ctx = _Ctx()
    try:
        for page_index in range(doc.page_count):
            page = doc[page_index]
            skew = raster.estimate_skew(page) if raster.is_scanned(page) else 0.0
            if not skew:
                _ingest_page(ctx, page, page_index)
                continue
            # A tilted scan is read on a straightened copy: ruled tables and answer lines are
            # only found when they run straight across. Anchors keep the tilt so answers are
            # written back rotated onto the original page.
            straight_doc, straight = raster.straighten(page, skew)
            try:
                first = len(ctx.candidates)
                _ingest_page(ctx, straight, page_index)
                for k in range(first, len(ctx.candidates)):
                    cand = ctx.candidates[k]
                    if isinstance(cand.anchor, PdfRegionAnchor | PdfCheckboxAnchor):
                        anchor = cand.anchor.model_copy(update={"skew": skew})
                        ctx.candidates[k] = cand.model_copy(update={"anchor": anchor})
            finally:
                straight_doc.close()
        page_count = doc.page_count
    finally:
        doc.close()
    return IngestResult(
        format="pdf",
        page_count=page_count,
        blocks=ctx.blocks,
        candidates=ctx.candidates,
        tables=ctx.tables,
        block_paths=ctx.block_paths,
    )


def _ingest_page(ctx: _Ctx, page: pymupdf.Page, page_index: int) -> None:
    pno = page_index + 1
    claimed: list[pymupdf.Rect] = []
    pending: list[_Pending] = []

    # 1. Widgets.
    for widget in widgets_of(page):
        wtype = WIDGET_TYPES.get(widget.field_type)
        if wtype is None:
            continue
        rect = pymupdf.Rect(widget.rect)
        on_state: str | None = None
        if wtype in ("checkbox", "radio"):
            state = widget.on_state()
            on_state = str(state) if state not in (None, False) else "Yes"
        multiline = bool(widget.field_flags & pymupdf.PDF_TX_FIELD_IS_MULTILINE)
        pending.append(
            _Pending(
                kind=CandidateKind.FORM_FIELD,
                anchor=PdfWidgetAnchor(
                    page=page_index,
                    name=widget.field_name or "",
                    widget_type=wtype,
                    on_state=on_state,
                ),
                rect=rect,
                label=f"form field '{widget.field_name}' ({wtype}"
                + (f", option '{on_state}')" if wtype == "radio" else ")"),
                capacity="long" if multiline or rect.height > 30 else "short",
            )
        )
        claimed.append(rect)

    # A scanned page has no text or drawings to read: OCR gives the words with positions, and
    # the page image gives the ruled lines, grids, and boxes (pdf/raster.py).
    scanned = raster.is_scanned(page)
    loose_lines: list[raster.Segment] = []
    grids: list[raster.Grid] = []
    squares: list[pymupdf.Rect] = []
    if scanned:
        horizontal, vertical = raster.page_segments(page)
        grids, loose_lines = raster.find_grids(horizontal, vertical)
        squares = raster.small_squares(page, CHECKBOX_MIN, CHECKBOX_MAX)
        ocr = page.get_textpage_ocr(dpi=300, full=True, tessdata=_tessdata())
        rules = [pymupdf.Rect(seg.a, seg.pos - 1.5, seg.b, seg.pos + 1.5) for seg in loose_lines]
        text_blocks = _text_blocks(page, ocr, [g.bbox for g in grids] + squares + rules)
    else:
        text_blocks = _text_blocks(page)

    # 2. Tables.
    table_blocks: list[tuple[pymupdf.Rect, str, str]] = []  # (bbox, table id, text)
    tables: list[Any]
    if scanned:
        tables = [_RasterTable(page, g) for g in grids if len(g.xs) > 2 or len(g.ys) > 2]
    else:
        try:
            finder = cast("Any", page).find_tables()
            tables = list(finder.tables) if finder is not None else []
        except (ValueError, RuntimeError):
            tables = []
    graph_papers: list[pymupdf.Rect] = []
    paper = raster.paper_level(page) if tables else 255
    for table in tables:
        tbbox = pymupdf.Rect(table.bbox)
        if any(_overlaps(tbbox, r) for r in claimed):
            continue
        grid = table.extract()
        if (
            scanned
            and table.row_count * table.col_count > 1
            and not any(
                (cell or "").strip() not in ("", "(drawing)", "(unreadable)")
                for row in grid
                for cell in row
            )
        ):
            continue  # ruled boxes with no words at all: part of a drawing, not a table
        if _is_graph_paper(table, grid):
            graph_papers.append(tbbox)
            continue
        tid = ctx.next_t()
        cell_doubt = DOUBT_OPEN_TABLE if scanned and getattr(table, "framed_sides", 4) < 4 else None
        cells: list[TableCell] = []
        lines_out = [f"TABLE {table.row_count} rows x {table.col_count} cols"]
        for r, row in enumerate(table.rows):
            row_text: list[str] = []
            for c, cell_bbox in enumerate(row.cells):
                if cell_bbox is None:
                    cells.append(TableCell(row=r, col=c, text="(merged)"))
                    row_text.append("(merged)")
                    continue
                text = (grid[r][c] or "").strip() if r < len(grid) and c < len(grid[r]) else ""
                if text:
                    cells.append(TableCell(row=r, col=c, text=text))
                    row_text.append(text)
                    continue
                crect = pymupdf.Rect(cell_bbox)
                if crect.width < MIN_CELL or crect.height < MIN_CELL:
                    # A sliver between two nearly coincident rules, not room to write.
                    cells.append(TableCell(row=r, col=c, text="(merged)"))
                    row_text.append("(merged)")
                    continue
                if raster.is_shaded(page, crect, paper):
                    # A grayed-out cell is the manual saying "nothing goes here".
                    cells.append(TableCell(row=r, col=c, text="(shaded)"))
                    row_text.append("(shaded)")
                    continue
                cand = _Pending(
                    kind=CandidateKind.EMPTY_CELL,
                    anchor=PdfRegionAnchor(
                        page=page_index, rect=_rect(adjust(crect, 1, 1, -1, -1))
                    ),
                    rect=crect,
                    label=f"table {tid} row {r} col {c}",
                    capacity="image" if crect.height >= 72 else "short",
                    table=tid,
                    row=r,
                    col=c,
                    doubt=cell_doubt,
                )
                cand.id = ctx.next_c()
                pending.append(cand)
                cells.append(TableCell(row=r, col=c, text="", candidate=cand.id))
                row_text.append(f"⟦{cand.id}⟧")
            lines_out.append(f"r{r}: " + " | ".join(row_text))
        ctx.tables.append(
            TableInfo(
                id=tid,
                location=tid,
                rows=table.row_count,
                cols=table.col_count,
                cells=cells,
            )
        )
        table_blocks.append((tbbox, tid, "\n".join(lines_out)))
        claimed.append(tbbox)

    def in_table(r: pymupdf.Rect) -> bool:
        return any(_overlaps(r, tb[0], -1.0) for tb in table_blocks)

    # 3. Underscores and glyph checkboxes in text.
    underscore_marks: dict[int, list[tuple[int, int, _Pending]]] = {}
    lines_flat: list[_Line] = [ln for b in text_blocks for ln in b.lines]
    for li, line in enumerate(lines_flat if not scanned else []):
        if in_table(line.bbox):
            continue
        text = "".join(ch.c for ch in line.chars)
        for m in re.finditer(r"_{3,}", text):
            chars = line.chars[m.start() : m.end()]
            rect = pymupdf.Rect(chars[0].bbox)
            for ch in chars[1:]:
                rect |= ch.bbox
            baseline = chars[0].origin_y
            size = chars[0].size
            region = pymupdf.Rect(rect.x0, baseline - size * 1.15, rect.x1, baseline + 1.5)
            cand = _Pending(
                kind=CandidateKind.BLANK,
                anchor=PdfRegionAnchor(
                    page=page_index, rect=_rect(region), baselines=[round(baseline, 2)]
                ),
                rect=region,
                capacity="long" if rect.width > 300 else "short",
            )
            pending.append(cand)
            underscore_marks.setdefault(li, []).append((m.start(), m.end(), cand))
            claimed.append(region)
        for ci, ch in enumerate(line.chars):
            if ch.c in UNCHECKED_GLYPHS:
                cand = _Pending(
                    kind=CandidateKind.CHECKBOX,
                    anchor=PdfCheckboxAnchor(page=page_index, rect=_rect(ch.bbox)),
                    rect=pymupdf.Rect(ch.bbox),
                )
                pending.append(cand)
                underscore_marks.setdefault(li, []).append((ci, ci + 1, cand))
                claimed.append(pymupdf.Rect(ch.bbox))

    # 4. Drawn geometry.
    text_rects = [ln.bbox for ln in lines_flat]
    h_lines: list[tuple[float, float, float]] = []  # (y, x0, x1)
    rects: list[pymupdf.Rect] = []
    dotted: set[tuple[float, float, float]] = set()
    if scanned:
        h_lines = [(seg.pos, seg.a, seg.b) for seg in loose_lines]
        dotted = {(seg.pos, seg.a, seg.b) for seg in loose_lines if seg.dotted}
        rects = squares + [g.bbox for g in grids if len(g.xs) == 2 and len(g.ys) == 2]
    ink_cache: list[Any] = []

    def page_ink() -> Any:
        """The rendered page's ink, computed once and only if needed."""
        if not ink_cache:
            ink_cache.append(raster.ink(page))
        return ink_cache[0]

    outlines: list[pymupdf.Rect] = []
    for drawing in page.get_drawings() if not scanned else []:
        items = drawing.get("items", [])
        if _is_shape(items):
            # A rounded frame or other outline drawn as one path: its edges are not answer
            # lines. The outline itself is a box (a drawing area when empty).
            outline = pymupdf.Rect(drawing["rect"])
            outlines.append(outline)
            rects.append(outline)
            continue
        for item in items:
            op = item[0]
            if op == "l":
                p1, p2 = item[1], item[2]
                if abs(p1.y - p2.y) < 0.8 and abs(p2.x - p1.x) >= MIN_LINE_LENGTH:
                    h_lines.append(((p1.y + p2.y) / 2, min(p1.x, p2.x), max(p1.x, p2.x)))
            elif op == "re":
                r = pymupdf.Rect(item[1])
                if r.height <= 1.6 and r.width >= MIN_LINE_LENGTH:
                    h_lines.append(((r.y0 + r.y1) / 2, r.x0, r.x1))
                else:
                    rects.append(r)
            elif op == "qu":
                rects.append(pymupdf.Rect(item[1].rect))

    # Drawings outside the visible page (off the crop box) are not on the student's copy.
    visible = page.rect
    h_lines = [
        (y, x0, x1)
        for (y, x0, x1) in h_lines
        if visible.y0 <= y <= visible.y1 and x0 >= visible.x0 - 1 and x1 <= visible.x1 + 1
    ]
    rects = [r for r in rects if visible.contains(r)]
    box_edges: list[pymupdf.Rect] = []
    lattices, rects = _lattices(rects)
    for r in graph_papers + lattices:
        if in_table(r) or any(_overlaps(r, c, -0.5) for c in claimed):
            continue
        pending.append(
            _Pending(
                kind=CandidateKind.BOX,
                anchor=PdfRegionAnchor(page=page_index, rect=_rect(r)),
                rect=r,
                label="graph paper",
                capacity="image",
            )
        )
        claimed.append(r)
        box_edges.append(r)
    for r in rects:
        if in_table(r) or any(_overlaps(r, c, -0.5) for c in claimed):
            continue
        if CHECKBOX_MIN <= r.width <= CHECKBOX_MAX and CHECKBOX_MIN <= r.height <= CHECKBOX_MAX:
            if abs(r.width - r.height) <= 3:
                pending.append(
                    _Pending(
                        kind=CandidateKind.CHECKBOX,
                        anchor=PdfCheckboxAnchor(page=page_index, rect=_rect(r)),
                        rect=r,
                    )
                )
                claimed.append(r)
                box_edges.append(r)
            continue
        if r.width >= BOX_MIN_W and r.height >= BOX_MIN_H:
            inner = adjust(r, 2, 2, -2, -2)
            if any(r is o for o in outlines):
                # An outline drawn as one path (a rounded scale) is a drawing area when its
                # words are only small labels and it holds no answer lines of its own.
                worded = sum(
                    (t & inner).width * (t & inner).height
                    for t in text_rects
                    if t.intersects(inner)
                )
                # A line inside with ink just above it is the scale's own tick baseline.
                ink_mask = page_ink()
                lined = any(
                    inner.contains(pymupdf.Point((a + b) / 2, y))
                    and raster.ink_fraction(ink_mask, pymupdf.Rect(a + 2, y - 10, b - 2, y - 2.5))
                    < WRITING_BAND_MAX_INK
                    for y, a, b in h_lines
                )
                empty = worded <= BOX_MAX_TEXT * r.width * r.height and not lined
            else:
                empty = not any(_overlaps(inner, t) for t in text_rects)
            if empty:
                pending.append(
                    _Pending(
                        kind=CandidateKind.BOX,
                        anchor=PdfRegionAnchor(
                            page=page_index, rect=_rect(adjust(r, 4, 4, -4, -4))
                        ),
                        rect=r,
                        capacity="image",
                        doubt=DOUBT_OUTLINE if any(r is o for o in outlines) else None,
                    )
                )
                claimed.append(r)
            box_edges.append(r)

    def is_box_edge(y: float, x0: float, x1: float) -> bool:
        return any(
            (abs(y - b.y0) < 1.5 or abs(y - b.y1) < 1.5) and x0 >= b.x0 - 2 and x1 <= b.x1 + 2
            for b in box_edges
        )

    def is_text_underline(y: float, x0: float, x1: float) -> bool:
        """Letters sit on most of the line. Measured on the letters themselves: a line's box
        also spans a gap left for an answer ("trial 1 ______ sec.")."""
        for ln in lines_flat:
            t = ln.bbox
            if not (t.y1 - 3 <= y <= t.y1 + 3) or min(x1, t.x1) <= max(x0, t.x0):
                continue
            covered = sum(
                max(0.0, min(x1, ch.bbox.x1) - max(x0, ch.bbox.x0))
                for ch in ln.chars
                if ch.c.strip()
            )
            if covered > 0.5 * (x1 - x0):
                return True
        return False

    sizes = sorted(ch.size for ln in lines_flat for ch in ln.chars)
    body_size = sizes[len(sizes) // 2] if sizes else 10.0

    def is_heading_rule(y: float, x0: float, x1: float) -> bool:
        """A rule drawn under a heading ("DATA ______________"): the heading sits on the line
        at its left end and is set larger than the body text or in capitals. A label on its
        answer line ("Name: ____") is body-sized and ends with a colon."""
        for ln in lines_flat:
            t = ln.bbox
            text = "".join(ch.c for ch in ln.chars).strip()
            letters = [ch for ch in text if ch.isalpha()]
            capitals = len(letters) >= 3 and all(ch.isupper() for ch in letters)
            larger = max(ch.size for ch in ln.chars) >= 1.15 * body_size
            if not (capitals or larger) or text.endswith(":"):
                continue
            on_left_end = t.y1 - 4 <= y <= t.y1 + 8 and abs(t.x0 - x0) <= 8 and t.x1 < x1
            # A title set between two rules, often centered: one rule just above, one just below.
            within = t.x0 >= x0 - 2 and t.x1 <= x1 + 2 and t.width >= 0.15 * (x1 - x0)
            framing = within and (t.y1 - 4 <= y <= t.y1 + 8 or t.y0 - 12 <= y <= t.y0 + 2)
            if on_left_end or framing:
                return True
        return False

    usable = sorted(
        (y, x0, x1)
        for (y, x0, x1) in h_lines
        if not in_table(pymupdf.Rect(x0, y - 1, x1, y + 1))
        and not is_box_edge(y, x0, x1)
        and not is_text_underline(y, x0, x1)
        and not is_heading_rule(y, x0, x1)
    )
    # An answer line has room to write above it. A line with ink just above it is part of a
    # figure (a scale, an apparatus drawing) or a rule under text, not a place to write.
    if usable:
        ink_mask = page_ink()
        kept: list[tuple[float, float, float]] = []
        for y, x0, x1 in usable:
            if not scanned and not raster.line_visible(ink_mask, y, x0, x1):
                continue  # drawn in white, clipped away, or covered: not on the student's copy
            if (
                raster.ink_fraction(ink_mask, pymupdf.Rect(x0 + 2, y - 10, x1 - 2, y - 2.5))
                >= WRITING_BAND_MAX_INK
            ):
                continue
            # What hangs off the line's ends tells a drawn shape from a fill-in line.
            down_l = raster.side_at(ink_mask, x0, y, 1, up=False)
            down_r = raster.side_at(ink_mask, x1, y, -1, up=False)
            up_l = raster.side_at(ink_mask, x0, y, 1, up=True)
            up_r = raster.side_at(ink_mask, x1, y, -1, up=True)
            if down_l >= SIDE_MIN and down_r >= SIDE_MIN:
                # Top edge of a box drawn as a path (a rounded scale or frame): one drawing area.
                region = pymupdf.Rect(x0, y, x1, y + min(down_l, down_r))
                has_text = any(_overlaps(adjust(region, 2, 2, -2, -2), t) for t in text_rects)
                # With words inside it is a label box or a printed table, not a place to draw.
                if not has_text and not any(_overlaps(region, c, -1.0) for c in claimed):
                    pending.append(
                        _Pending(
                            kind=CandidateKind.BOX,
                            anchor=PdfRegionAnchor(page=page_index, rect=_rect(region)),
                            rect=region,
                            label="drawn frame",
                            capacity="image",
                            doubt=DOUBT_FRAME,
                        )
                    )
                    claimed.append(region)
                continue
            if up_l >= SIDE_MIN and up_r >= SIDE_MIN:
                continue  # bottom edge of such a box
            if (up_l >= AXIS_MIN and down_l < SIDE_MIN and up_r < SIDE_MIN) or (
                up_r >= AXIS_MIN and down_r < SIDE_MIN and up_l < SIDE_MIN
            ):
                continue  # a graph's axis: a tall stroke rising from one end only
            kept.append((y, x0, x1))
        usable = kept
    # Group stacked lines with the same horizontal extent into multi-line answer areas.
    groups: list[list[tuple[float, float, float]]] = []
    for ln in usable:
        y, x0, x1 = ln
        if groups:
            last = groups[-1][-1]
            pitch = y - last[0]
            same_extent = abs(x0 - last[1]) < 3 and abs(x1 - last[2]) < 3
            steady = len(groups[-1]) < 2 or (
                abs(pitch - (groups[-1][-1][0] - groups[-1][-2][0])) < 3
            )
            if same_extent and 10 <= pitch <= LINE_GROUP_MAX_PITCH and steady:
                groups[-1].append(ln)
                continue
        groups.append([ln])
    for group in groups:
        y_first, x0, x1 = group[0]
        y_last = group[-1][0]
        pitch = (y_last - y_first) / (len(group) - 1) if len(group) > 1 else 16.0
        top = y_first - min(pitch, 18.0) + 2
        region = pymupdf.Rect(x0, top, x1, y_last + 1.5)
        if any(_overlaps(region, c, -1.0) for c in claimed):
            continue
        pending.append(
            _Pending(
                kind=CandidateKind.LINES if len(group) > 1 else CandidateKind.BLANK,
                anchor=PdfRegionAnchor(
                    page=page_index,
                    rect=_rect(region),
                    baselines=[round(g[0] - 1.5, 2) for g in group],
                ),
                rect=region,
                capacity="long" if len(group) > 1 or (x1 - x0) > 300 else "short",
                label=f"{len(group)} answer lines" if len(group) > 1 else "",
                doubt=DOUBT_DOTTED if any(g in dotted for g in group) else None,
            )
        )
        claimed.append(region)

    # 5. Empty space under question-like text.
    body_blocks = [b for b in text_blocks if not in_table(b.bbox)]
    flow: list[pymupdf.Rect] = [b.bbox for b in body_blocks] + [tb[0] for tb in table_blocks]
    flow += [p.rect for p in pending]
    # Pictures and drawings (charts, apparatus) fill space too; an answer area is blank paper.
    flow += [pymupdf.Rect(i["bbox"]) & page.rect for i in page.get_image_info()]
    if not scanned:
        flow += [pymupdf.Rect(r) for r in cast("Any", page).cluster_drawings()]
    flow = [r for r in flow if not r.is_empty]
    flow.sort(key=lambda r: float(r.y0))
    left = min((b.bbox.x0 for b in body_blocks), default=72.0)
    right = max(
        max((b.bbox.x1 for b in body_blocks), default=page.rect.width - 72),
        page.rect.width - 72,
    )
    bottom_margin = page.rect.height - 54
    for b in body_blocks:
        text = " ".join("".join(ch.c for ch in ln.chars) for ln in b.lines)
        if not _is_question_like(text):
            continue
        below = [r for r in flow if r.y0 >= b.bbox.y1 - 1 and r is not b.bbox]
        next_top = min((r.y0 for r in below), default=bottom_margin)
        gap = next_top - b.bbox.y1
        if gap >= SPACE_MIN_GAP:
            region = pymupdf.Rect(left, b.bbox.y1 + 6, right, next_top - 6)
            if any(_overlaps(region, c, -1.0) for c in claimed):
                continue
            pending.append(
                _Pending(
                    kind=CandidateKind.SPACE,
                    anchor=PdfRegionAnchor(page=page_index, rect=_rect(region)),
                    rect=region,
                    capacity="long",
                    label="empty answer space",
                )
            )
            claimed.append(region)

    _emit(ctx, pno, text_blocks, lines_flat, underscore_marks, table_blocks, pending, in_table)


def _marker(c: _Pending) -> str:
    if c.kind == CandidateKind.CHECKBOX:
        return f"⟦{c.id}:☐⟧"
    if c.label and c.kind != CandidateKind.EMPTY_CELL:
        return f"⟦{c.id}: {c.label}⟧"
    return f"⟦{c.id}⟧"


def _emit(
    ctx: _Ctx,
    pno: int,
    text_blocks: list[_TextBlock],
    lines_flat: list[_Line],
    underscore_marks: dict[int, list[tuple[int, int, _Pending]]],
    table_blocks: list[tuple[pymupdf.Rect, str, str]],
    pending: list[_Pending],
    in_table: Any,
) -> None:
    """Assign ids in reading order and produce blocks with inline markers."""
    for c in pending:
        if not c.id:
            c.id = ""  # assigned below in reading order

    # Items in reading order: text blocks, tables, and stand-alone candidates.
    items: list[tuple[float, float, str, object]] = []
    line_index = {id(ln): i for i, ln in enumerate(lines_flat)}
    inline_pending: set[int] = set()
    for marks in underscore_marks.values():
        for _, _, cand in marks:
            inline_pending.add(id(cand))

    # Stand-alone candidates that sit on a text line (e.g. a drawn checkbox before "Yes",
    # or a drawn blank after "Name:") are inlined into that line.
    line_inserts: dict[int, list[tuple[float, _Pending]]] = {}
    for cand in pending:
        if id(cand) in inline_pending or cand.table is not None:
            continue
        if cand.kind in (CandidateKind.CHECKBOX, CandidateKind.BLANK, CandidateKind.FORM_FIELD):
            for ln in lines_flat:
                if in_table(ln.bbox):
                    continue
                mid = (cand.rect.y0 + cand.rect.y1) / 2
                if ln.bbox.y0 - 2 <= mid <= ln.bbox.y1 + 4 and cand.rect.height < 30:
                    line_inserts.setdefault(line_index[id(ln)], []).append((cand.rect.x0, cand))
                    inline_pending.add(id(cand))
                    break

    for b in text_blocks:
        if in_table(b.bbox):
            continue
        items.append((b.bbox.y0, b.bbox.x0, "text", b))
    for tb in table_blocks:
        items.append((tb[0].y0, tb[0].x0, "table", tb))
    for cand in pending:
        if id(cand) in inline_pending or cand.table is not None:
            continue
        items.append((cand.rect.y0, cand.rect.x0, "cand", cand))
    items.sort(key=lambda it: (round(it[0] / 3), it[1]))

    block_no = 0
    last_text = ""
    for _, _, kind, obj in items:
        block_no += 1
        bid = f"pg{pno}.b{block_no}"
        if kind == "table":
            _bbox, tid, text = obj  # type: ignore[misc]
            ctx.block_paths[tid] = f"{pno - 1}:table"
            for cand in pending:
                if cand.table == tid:
                    _add_candidate(ctx, cand, tid, f"table {tid} row {cand.row} col {cand.col}")
            ctx.blocks.append(Block(id=tid, text=text, page=pno, table=tid))
            continue
        if kind == "cand":
            cand: _Pending = obj  # type: ignore[assignment]
            if not cand.id:
                cand.id = ctx.next_c()
            marker = _marker(cand)
            _add_candidate(ctx, cand, bid, f"{last_text[-90:]} {marker}".strip())
            ctx.blocks.append(Block(id=bid, text=marker, page=pno))
            ctx.block_paths[bid] = f"{pno - 1}:{block_no}"
            continue
        block: _TextBlock = obj  # type: ignore[assignment]
        line_texts: list[str] = []
        for ln in block.lines:
            li = line_index[id(ln)]
            pieces: list[tuple[float, str]] = []
            skip: set[int] = set()
            for start, end, cand in underscore_marks.get(li, []):
                if not cand.id:
                    cand.id = ctx.next_c()
                pieces.append((ln.chars[start].bbox.x0, _marker(cand)))
                skip.update(range(start, end))
            for x, cand in line_inserts.get(li, []):
                if not cand.id:
                    cand.id = ctx.next_c()
                pieces.append((x, _marker(cand)))
            for ci, ch in enumerate(ln.chars):
                if ci not in skip:
                    pieces.append((ch.bbox.x0, ch.c))
            pieces.sort(key=lambda p: p[0])
            line_text = "".join(p[1] for p in pieces)
            line_texts.append(line_text)
            for start, _, cand in underscore_marks.get(li, []):
                _add_candidate(ctx, cand, bid, line_text)
                del start
            for _, cand in line_inserts.get(li, []):
                _add_candidate(ctx, cand, bid, line_text)
        text = "\n".join(line_texts)
        ctx.blocks.append(Block(id=bid, text=text, page=pno))
        ctx.block_paths[bid] = f"{pno - 1}:{block_no}"
        last_text = text


def _add_candidate(ctx: _Ctx, cand: _Pending, location: str, context: str) -> None:
    if not cand.id:
        cand.id = ctx.next_c()
    if any(c.id == cand.id for c in ctx.candidates):
        return
    ctx.candidates.append(
        Candidate(
            id=cand.id,
            kind=cand.kind,
            anchor=cand.anchor,
            location=location,
            table=cand.table,
            row=cand.row,
            col=cand.col,
            context=context.replace("\n", " ").strip(),
            capacity=cand.capacity,
            doubt=cand.doubt,
        )
    )
