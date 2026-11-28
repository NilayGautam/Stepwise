"""Deterministic DOCX ingest: find every candidate input location without an LLM."""

from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass, field
from typing import Any, cast

import docx
from lxml import etree

from stepwise_engine.docx import ooxml
from stepwise_engine.docx.ooxml import El
from stepwise_engine.schema import (
    Anchor,
    Block,
    Candidate,
    CandidateKind,
    DocxAreaAnchor,
    DocxCanvasAnchor,
    DocxCellAnchor,
    DocxCheckboxAnchor,
    DocxContentControlAnchor,
    DocxLinesAnchor,
    DocxParagraphAnchor,
    DocxSpanAnchor,
    DocxTextBoxAnchor,
    IngestResult,
    TableCell,
    TableInfo,
)

UNDERSCORES = re.compile(r"_{3,}")
LINE_ONLY = re.compile(r"^[\s_]*_{5,}[\s_]*$")
QUESTION_START = re.compile(r"^\s*(\(?\d+[.)]|\(?[a-hA-H][.)]|Q\d+[.:)]?)\s")
QUESTION_WORDS = re.compile(
    r"\b(explain|describe|calculate|sketch|draw|record|show|compare|predict|discuss|"
    r"justify|list|identify|determine|why|how|what)\b",
    re.IGNORECASE,
)
IMAGE_ROW_TWIPS = 1440  # rows at least one inch tall are likely meant for a drawing or graph
CONTEXT_CHARS = 90
# Prompts that ask for a picture: the empty space after them is a drawing area.
DRAW_PROMPT = re.compile(
    r"\b(draw|sketch|plot|diagram)\w*\b"
    r"|\b(make|construct|prepare|create|produce)\s+(a|an|the|your)\s+(\w+\s+)?"
    r"(graph|plot|diagram|sketch|drawing|chart)\b"
    r"|^\s*(\(?\w{1,3}[.)]\s+)?graph\b",
    re.IGNORECASE,
)
EMU_PER_INCH = 914400
# A text box at least this big (both ways) has room for a picture, not just a word or two.
IMAGE_BOX_EMU = EMU_PER_INCH
DOUBT_BORDERLESS_BOX = (
    "An empty text box with no border or fill. It may be left over from the page layout "
    "rather than a space to fill in."
)
DOUBT_LONE_BORDER = (
    "An empty box drawn with a paragraph border, with no question before it. It may be "
    "decoration rather than a space to fill in."
)
DOUBT_FRAME = "An empty frame. It may hold the page layout rather than a space to fill in."


def _is_question_like(text: str) -> bool:
    stripped = text.strip()
    if not stripped:
        return False
    return (
        stripped.endswith("?")
        or bool(QUESTION_START.match(stripped))
        or (bool(QUESTION_WORDS.search(stripped)) and stripped.endswith((":", ".")))
    )


def _has_drawing(el: El) -> bool:
    return any(
        True
        for _ in el.iter(
            ooxml.w("drawing"),
            ooxml.w("pict"),
            "{http://schemas.openxmlformats.org/markup-compatibility/2006}AlternateContent",
        )
    )


def _context(text: str, start: int, end: int, marker: str) -> str:
    before = text[max(0, start - CONTEXT_CHARS) : start]
    after = text[end : end + CONTEXT_CHARS]
    return f"{before}{marker}{after}".replace("\n", " ").strip()


@dataclass
class _Mark:
    start: int
    end: int
    marker: str


@dataclass
class _Builder:
    body: El
    blocks: list[Block] = field(default_factory=list)
    candidates: list[Candidate] = field(default_factory=list)
    tables: list[TableInfo] = field(default_factory=list)
    block_paths: dict[str, str] = field(default_factory=dict)
    border_styles: dict[str, set[str]] = field(default_factory=dict)
    _p: int = 0
    _t: int = 0
    _c: int = 0

    def next_p(self) -> str:
        self._p += 1
        return f"p{self._p}"

    def next_t(self) -> str:
        self._t += 1
        return f"t{self._t}"

    def next_c(self) -> str:
        self._c += 1
        return f"c{self._c}"

    def path(self, el: El) -> str:
        return ooxml.element_path(self.body, el)

    # -- inline candidates inside one paragraph --------------------------------

    def inline_candidates(
        self,
        paragraph: El,
        location: str,
        *,
        table: str | None = None,
        row: int | None = None,
        col: int | None = None,
        whole_line: bool = False,
    ) -> list[_Mark]:
        """Find underscore blanks, checkboxes, and content controls inside a paragraph."""
        text = ooxml.paragraph_text(paragraph)
        segs = ooxml.segments(paragraph)
        marks: list[_Mark] = []
        p_path = self.path(paragraph)

        # Content controls (inline w:sdt that are plain text or date).
        sdt_ranges: list[tuple[int, int]] = []
        for sdt in paragraph.iter(ooxml.SDT):
            if ooxml.in_text_box(sdt, paragraph):
                continue  # found with the text box's own paragraphs below
            pr = sdt.find(ooxml.SDT_PR)
            if pr is None:
                continue
            if pr.find(ooxml.w14("checkbox")) is not None:
                continue  # handled by glyph scan below
            if any(
                pr.find(ooxml.w(t)) is not None
                for t in ("dropDownList", "comboBox", "picture", "docPartObj", "citation")
            ):
                continue
            inside = [s for s in segs if _is_descendant(s.node, sdt)]
            if inside:
                start, end = inside[0].start, inside[-1].end
            else:
                # Empty control: place the marker where it sits in the flow.
                start = end = _offset_before(segs, sdt)
            cid = self.next_c()
            marker = f"⟦{cid}⟧"
            self.candidates.append(
                Candidate(
                    id=cid,
                    kind=CandidateKind.CONTENT_CONTROL,
                    anchor=DocxContentControlAnchor(path=self.path(sdt)),
                    location=location,
                    table=table,
                    row=row,
                    col=col,
                    context=_context(text, start, end, marker),
                )
            )
            marks.append(_Mark(start, end, marker))
            sdt_ranges.append((start, end))

        def in_sdt(offset: int) -> bool:
            return any(s <= offset < e for s, e in sdt_ranges)

        for m in UNDERSCORES.finditer(text):
            if in_sdt(m.start()):
                continue
            cid = self.next_c()
            marker = f"⟦{cid}⟧"
            self.candidates.append(
                Candidate(
                    id=cid,
                    kind=CandidateKind.BLANK,
                    anchor=DocxSpanAnchor(block=p_path, start=m.start(), end=m.end()),
                    location=location,
                    table=table,
                    row=row,
                    col=col,
                    context=_context(text, m.start(), m.end(), marker),
                    capacity="long" if whole_line else "short",
                )
            )
            marks.append(_Mark(m.start(), m.end(), marker))

        for i, ch in enumerate(text):
            if ch in ooxml.UNCHECKED_GLYPHS:
                cid = self.next_c()
                marker = f"⟦{cid}:☐⟧"
                self.candidates.append(
                    Candidate(
                        id=cid,
                        kind=CandidateKind.CHECKBOX,
                        anchor=DocxCheckboxAnchor(block=p_path, offset=i),
                        location=location,
                        table=table,
                        row=row,
                        col=col,
                        context=_context(text, i, i + 1, marker),
                    )
                )
                marks.append(_Mark(i, i + 1, marker))

        marks.extend(self.drawing_candidates(paragraph, location, segs, text, table, row, col))
        return marks

    def drawing_candidates(
        self,
        paragraph: El,
        location: str,
        segs: list[ooxml.Segment],
        text: str,
        table: str | None,
        row: int | None,
        col: int | None,
    ) -> list[_Mark]:
        """Text boxes and drawing canvases the paragraph hosts.

        An empty one is an answer space. A text box with text is read like the rest of the
        manual (it often holds a label, a caption, or a blank of its own), so the model sees it.
        """
        marks: list[_Mark] = []
        for txbx in ooxml.text_boxes(paragraph):
            at = _offset_before(segs, txbx)
            if not ooxml.is_empty_container(txbx):
                parts: list[str] = []
                for p in ooxml.text_box_paragraphs(txbx):
                    inner = self.inline_candidates(p, location, table=table, row=row, col=col)
                    parts.append(_apply_marks(ooxml.paragraph_text(p), inner))
                inside = " / ".join(x.strip() for x in parts if x.strip())
                if inside:
                    marks.append(_Mark(at, at, f" [text box: {inside}] "))
                continue
            size = ooxml.text_box_inner_emu(txbx)
            roomy = size is not None and min(size) >= IMAGE_BOX_EMU
            tall = size is not None and size[1] >= IMAGE_BOX_EMU // 2
            cid = self.next_c()
            marker = f"⟦{cid}: empty text box⟧"
            self.candidates.append(
                Candidate(
                    id=cid,
                    kind=CandidateKind.BOX,
                    anchor=DocxTextBoxAnchor(path=self.path(txbx)),
                    location=location,
                    table=table,
                    row=row,
                    col=col,
                    context=_context(text, at, at, marker),
                    capacity="image" if roomy else "long" if tall else "short",
                    doubt=None if ooxml.text_box_has_outline(txbx) else DOUBT_BORDERLESS_BOX,
                )
            )
            marks.append(_Mark(at, at, marker))
        for drawing in ooxml.canvases(paragraph):
            if not ooxml.canvas_is_empty(drawing):
                continue
            at = _offset_before(segs, drawing)
            cid = self.next_c()
            marker = f"⟦{cid}: empty drawing canvas⟧"
            self.candidates.append(
                Candidate(
                    id=cid,
                    kind=CandidateKind.BOX,
                    anchor=DocxCanvasAnchor(path=self.path(drawing)),
                    location=location,
                    table=table,
                    row=row,
                    col=col,
                    context=_context(text, at, at, marker),
                    capacity="image",
                )
            )
            marks.append(_Mark(at, at, marker))
        return marks


def _is_descendant(node: El, ancestor: El) -> bool:
    parent = node.getparent()
    while parent is not None:
        if parent is ancestor:
            return True
        parent = parent.getparent()
    return False


def _offset_before(segs: list[ooxml.Segment], target: El) -> int:
    """Text offset at which ``target`` sits, for empty inline elements."""
    offset = 0
    for seg in segs:
        if _precedes(target, seg.node):
            return seg.start
        offset = seg.end
    return offset


def _precedes(a: El, b: El) -> bool:
    """True if element ``a`` comes before element ``b`` in document order."""
    root = a.getroottree().getroot()
    for el in root.iter():
        if el is a:
            return True
        if el is b:
            return False
    return False


def _apply_marks(text: str, marks: list[_Mark]) -> str:
    out = text
    for m in sorted(marks, key=lambda m: m.start, reverse=True):
        out = out[: m.start] + m.marker + out[m.end :]
    return out


def _page_count(data: bytes) -> int | None:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if "docProps/app.xml" not in z.namelist():
                return None
            root = etree.fromstring(z.read("docProps/app.xml"))
    except (zipfile.BadZipFile, etree.XMLSyntaxError):
        return None
    for el in root.iter():
        if isinstance(el.tag, str) and el.tag.endswith("}Pages") and el.text and el.text.isdigit():
            return int(el.text)
    return None


def ingest_docx(data: bytes) -> IngestResult:
    document = docx.Document(io.BytesIO(data))
    body = ooxml.document_body(document)
    b = _Builder(body)

    b.border_styles = ooxml.bordered_styles(_styles_root(document))
    top = list(ooxml.iter_body_blocks(body))
    i = 0
    last_text_question_like = False
    last_text = ""
    while i < len(top):
        ref = top[i]
        if ref.kind == "tbl":
            _ingest_table(b, ref.el)
            last_text_question_like = False
            i += 1
            continue

        p = ref.el
        text = ooxml.paragraph_text(p)

        # Multi-line answer areas: consecutive paragraphs made only of underscores.
        if LINE_ONLY.match(text):
            group = [p]
            j = i + 1
            while (
                j < len(top)
                and top[j].kind == "p"
                and LINE_ONLY.match(ooxml.paragraph_text(top[j].el))
            ):
                group.append(top[j].el)
                j += 1
            pid = b.next_p()
            b.block_paths[pid] = b.path(p)
            if len(group) >= 2:
                cid = b.next_c()
                marker = f"⟦{cid}: {len(group)} answer lines⟧"
                b.candidates.append(
                    Candidate(
                        id=cid,
                        kind=CandidateKind.LINES,
                        anchor=DocxLinesAnchor(blocks=[b.path(g) for g in group]),
                        location=pid,
                        context=marker,
                        capacity="long",
                    )
                )
                b.blocks.append(Block(id=pid, text=marker))
            else:
                marks = b.inline_candidates(p, pid, whole_line=True)
                b.blocks.append(Block(id=pid, text=_apply_marks(text, marks)))
            last_text_question_like = False
            i = j
            continue

        # Empty paragraphs: a bordered box or frame, or the answer space after a question.
        if not text.strip() and not _has_drawing(p):
            j = i
            while (
                j < len(top)
                and top[j].kind == "p"
                and not ooxml.paragraph_text(top[j].el).strip()
                and not _has_drawing(top[j].el)
            ):
                j += 1
            _empty_run(b, [r.el for r in top[i:j]], last_text if last_text_question_like else None)
            last_text_question_like = False
            i = j
            continue

        pid = b.next_p()
        b.block_paths[pid] = b.path(p)
        marks = b.inline_candidates(p, pid)
        b.blocks.append(Block(id=pid, text=_apply_marks(text, marks)))
        last_text_question_like = _is_question_like(text) and not marks
        last_text = text
        i += 1

    return IngestResult(
        format="docx",
        page_count=_page_count(data),
        blocks=b.blocks,
        candidates=b.candidates,
        tables=b.tables,
        block_paths=b.block_paths,
    )


def _styles_root(document: object) -> El | None:
    try:
        return cast("El", cast("Any", document).styles.element)
    except (AttributeError, KeyError, NotImplementedError):
        return None


def _boxed(b: _Builder, p: El) -> bool:
    """A paragraph drawn as (part of) a box: borders on both sides, or a frame."""
    sides = ooxml.paragraph_border_sides(p, b.border_styles)
    return {"left", "right"} <= sides or ooxml.is_framed(p)


def _box_runs(b: _Builder, group: list[El]) -> list[list[El]]:
    """Consecutive boxed paragraphs that form one closed box (Word joins their borders)."""
    runs: list[list[El]] = []
    current: list[El] = []
    for p in [*group, None]:
        if p is not None and _boxed(b, p):
            current.append(p)
            continue
        if current:
            first = ooxml.paragraph_border_sides(current[0], b.border_styles)
            last = ooxml.paragraph_border_sides(current[-1], b.border_styles)
            framed = all(ooxml.is_framed(x) for x in current)
            if framed or ("top" in first and "bottom" in last):
                runs.append(current)
            current = []
    return runs


def _area_anchor(b: _Builder, paragraphs: list[El]) -> Anchor:
    if len(paragraphs) == 1:
        return DocxParagraphAnchor(block=b.path(paragraphs[0]))
    return DocxAreaAnchor(blocks=[b.path(p) for p in paragraphs])


def _prompt_context(prompt: str | None, marker: str) -> str:
    if not prompt:
        return marker
    return f"{prompt.strip()[-CONTEXT_CHARS:]} {marker}".replace("\n", " ")


def _empty_run(b: _Builder, group: list[El], prompt: str | None) -> None:
    """Candidates for a run of empty paragraphs.

    - A closed box drawn with paragraph borders (or a frame) is a space to draw or write in.
    - After a question, the empty space is its answer space; after a prompt to draw, sketch,
      graph, or plot, it is a drawing area.
    """
    asks_drawing = prompt is not None and bool(DRAW_PROMPT.search(prompt))
    boxes = _box_runs(b, group)
    for box in boxes:
        pid = b.next_p()
        b.block_paths[pid] = b.path(box[0])
        cid = b.next_c()
        what = "empty frame" if all(ooxml.is_framed(x) for x in box) else "empty bordered box"
        marker = f"⟦{cid}: {what}⟧"
        doubt = None
        if prompt is None:
            doubt = DOUBT_FRAME if what == "empty frame" else DOUBT_LONE_BORDER
        b.candidates.append(
            Candidate(
                id=cid,
                kind=CandidateKind.BOX,
                anchor=_area_anchor(b, box),
                location=pid,
                context=_prompt_context(prompt, marker),
                capacity="image" if asks_drawing or len(box) >= 3 else "long",
                doubt=doubt,
            )
        )
        b.blocks.append(Block(id=pid, text=marker))
        prompt = None  # a box answers the question; later boxes stand on their own
    if boxes or prompt is None:
        return
    pid = b.next_p()
    b.block_paths[pid] = b.path(group[0])
    cid = b.next_c()
    if asks_drawing:
        marker = f"⟦{cid}: empty drawing area⟧"
        anchor: Anchor = _area_anchor(b, group)
    else:
        marker = f"⟦{cid}: empty answer space⟧"
        anchor = DocxParagraphAnchor(block=b.path(group[0]))
    b.candidates.append(
        Candidate(
            id=cid,
            kind=CandidateKind.EMPTY_PARAGRAPH,
            anchor=anchor,
            location=pid,
            context=_prompt_context(prompt, marker),
            capacity="image" if asks_drawing else "long",
        )
    )
    b.blocks.append(Block(id=pid, text=marker))


def _ingest_table(b: _Builder, tbl: El) -> None:
    tid = b.next_t()
    t_path = b.path(tbl)
    b.block_paths[tid] = t_path
    rows = ooxml.table_rows(tbl)
    cells: list[TableCell] = []
    grid: dict[tuple[int, int], str] = {}
    max_cols = 0
    for ref in ooxml.table_cells(tbl):
        max_cols = max(max_cols, ref.col + 1)
        if ref.continuation:
            cells.append(TableCell(row=ref.row, col=ref.col, text="(merged)"))
            grid[(ref.row, ref.col)] = "(merged)"
            continue
        text = ooxml.cell_text(ref.el)
        if not text and not _has_drawing(ref.el):
            cid = b.next_c()
            height = ooxml.row_height_twips(rows[ref.row])
            capacity = "image" if height is not None and height >= IMAGE_ROW_TWIPS else "short"
            b.candidates.append(
                Candidate(
                    id=cid,
                    kind=CandidateKind.EMPTY_CELL,
                    anchor=DocxCellAnchor(table=t_path, row=ref.row, col=ref.col),
                    location=tid,
                    table=tid,
                    row=ref.row,
                    col=ref.col,
                    context=f"table {tid} row {ref.row} col {ref.col}",
                    capacity=capacity,
                )
            )
            cells.append(TableCell(row=ref.row, col=ref.col, text="", candidate=cid))
            grid[(ref.row, ref.col)] = f"⟦{cid}⟧"
            continue
        # Non-empty cell: it may still contain inline blanks or checkboxes.
        parts: list[str] = []
        for p in ooxml.cell_paragraphs(ref.el):
            marks = b.inline_candidates(p, tid, table=tid, row=ref.row, col=ref.col)
            parts.append(_apply_marks(ooxml.paragraph_text(p), marks))
        marked = " / ".join(x for x in parts if x.strip())
        cells.append(TableCell(row=ref.row, col=ref.col, text=marked))
        grid[(ref.row, ref.col)] = marked

    lines = [f"TABLE {len(rows)} rows x {max_cols} cols"]
    for r in range(len(rows)):
        row_cells = [grid.get((r, c), "") for c in range(max_cols)]
        lines.append(f"r{r}: " + " | ".join(row_cells))
    text = "\n".join(lines)
    b.tables.append(TableInfo(id=tid, location=tid, rows=len(rows), cols=max_cols, cells=cells))
    b.blocks.append(Block(id=tid, text=text, table=tid))
