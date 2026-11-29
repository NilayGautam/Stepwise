"""Pictures and diagrams from the manual, shown on the steps that use them (spec/Tech.md,
Figures).

A figure is found in the document itself, without a model (a picture, or a drawing with curves
on a PDF page; a picture in a Word paragraph), with the manual's caption when it has one. It
goes on a step only when the step names it ("see Figure 2") or a small model pass picks it as
something the student must look at; the rest stay in the manual. Figures are rendered once,
when their section is published.
"""

from __future__ import annotations

import io
import logging
import re
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any, cast

import docx
import pymupdf

from stepwise_engine.docx import ooxml
from stepwise_engine.llm.gateway import ModelGateway, ModelRequest, ProviderError
from stepwise_engine.pdf.ingest import adjust
from stepwise_engine.pipeline import prompts
from stepwise_engine.pipeline.llm_models import LlmFigurePicks
from stepwise_engine.schema import (
    Figure,
    IngestResult,
    PdfCheckboxAnchor,
    PdfRegionAnchor,
    Section,
    Step,
    Usage,
)
from stepwise_engine.storage import BlobStore

log = logging.getLogger(__name__)

CAPTION = re.compile(r"^\s*fig(?:ure)?\.?\s*(\d+(?:\.\d+)?[a-z]?)\b", re.IGNORECASE)
REFERENCE = re.compile(r"\bfig(?:ure|s)?\.?\s*(\d+(?:\.\d+)?[a-z]?)\b", re.IGNORECASE)

MIN_SIDE_PT = 48.0  # smaller is an icon or a bullet
MIN_UNCAPTIONED_PT = 100.0  # an uncaptioned picture this small is usually a logo
MAX_PAGE_SHARE = 0.85  # a picture covering the page is a scan, not a figure
MERGE_GAP_PT = 12.0
CAPTION_GAP_PT = 48.0
PAD_PT = 6.0
LONG_SIDE_PX = 1400
MAX_PER_STEP = 2
EMU_PER_PT = 12700
IMAGE_TYPES = {"image/png": "png", "image/jpeg": "jpg"}


@dataclass(frozen=True)
class FoundFigure:
    id: str
    after_block: str | None
    caption: str | None
    page: int | None = None  # PDF: page index and the region to render
    rect: tuple[float, float, float, float] | None = None
    image: bytes | None = None  # Word: the embedded picture as it is
    content_type: str | None = None

    @property
    def number(self) -> str | None:
        m = CAPTION.match(self.caption or "")
        return m.group(1).lower() if m else None


def find_figures(ingest: IngestResult, data: bytes) -> list[FoundFigure]:
    """Every figure in the document, in reading order."""
    try:
        if ingest.format == "pdf":
            return _pdf_figures(ingest, data)
        return _docx_figures(ingest, data)
    except Exception:
        return []


def in_span(
    figures: list[FoundFigure], ingest: IngestResult, span: tuple[str, str]
) -> list[FoundFigure]:
    """The figures that sit inside a section, given its first and last block."""
    position = {b.id: i for i, b in enumerate(ingest.blocks)}
    if span[0] not in position or span[1] not in position:
        return []
    lo, hi = position[span[0]], position[span[1]]
    return [f for f in figures if f.after_block in position and lo <= position[f.after_block] <= hi]


def figure_lines(figures: list[FoundFigure], ingest: IngestResult) -> str:
    """How the figure pass lists figures: the model cannot see them, so it gets each one's
    caption and the text it follows."""
    text_of = {b.id: b.text for b in ingest.blocks}
    lines = []
    for f in figures:
        near = " ".join(text_of.get(f.after_block or "", "").split())[:160]
        caption = f" | caption: {f.caption}" if f.caption else ""
        lines.append(f"{f.id} | after {f.after_block}{caption} | follows: {near}")
    return "\n".join(lines)


def pick_figures(
    section: Section,
    figures: list[FoundFigure],
    ingest: IngestResult,
    gateway: ModelGateway,
    usage: list[Usage],
    lab: str,
) -> Section:
    """Ask a small model which of this section's figures a step needs (``Step.figure_ids``).

    A figure a step names by number is attached anyway (``with_figures``), so this only runs
    when some figure is left to decide on. Figures are a convenience: a failed call leaves the
    section without them instead of failing the lab.
    """
    text_of = {b.id: b.text for b in ingest.blocks}
    named = {f.id for st in section.steps for f in _named(st, figures, text_of)}
    open_ = [f for f in figures if f.id not in named]
    if not open_ or not section.steps:
        return section
    steps = "\n".join(
        f"{st.id} | {st.title}" + (f" | {st.detail}" if st.detail else "") for st in section.steps
    )
    task = prompts.FIGURES_TASK.format(lab=lab, steps=steps, figures=figure_lines(open_, ingest))
    try:
        result = gateway.generate(
            ModelRequest(
                system=prompts.FIGURES_SYSTEM,
                document=None,
                task=task,
                output_type=LlmFigurePicks,
                effort="low",
                max_tokens=4000,
                purpose="figures",
            )
        )
    except ProviderError as exc:
        log.warning("figure pass failed for %s: %s", section.id, exc)
        return section
    usage.append(result.usage)
    allowed = {f.id for f in open_}
    picks: dict[str, list[str]] = {}
    placed: set[str] = set()
    for use in result.output.uses:
        if use.figure in allowed and use.figure not in placed:
            placed.add(use.figure)
            picks.setdefault(use.step, []).append(use.figure)
    return section.model_copy(
        update={
            "steps": [
                st.model_copy(update={"figure_ids": picks.get(st.id, [])}) for st in section.steps
            ]
        }
    )


def with_figures(
    section: Section,
    ingest: IngestResult,
    figures: list[FoundFigure],
    data: bytes,
    store: BlobStore,
    prefix: str,
) -> Section:
    """Attach the figures this section's steps need, rendering each one once.

    A step gets a figure when its text names it ("see Figure 2") or when the figure pass picked
    it (``Step.figure_ids``, ids from ``figures``). Nothing else is shown: a figure no step
    needs stays in the manual, so steps stay quick to read.
    """
    by_id = {f.id: f for f in figures}
    text_of = {b.id: b.text for b in ingest.blocks}
    steps: list[Step] = []
    used: dict[str, FoundFigure] = {}
    for step in section.steps:
        chosen = _named(step, figures, text_of)
        chosen += [by_id[i] for i in step.figure_ids if i in by_id and by_id[i] not in chosen]
        chosen = chosen[:MAX_PER_STEP]
        for f in chosen:
            used[f.id] = f
        steps.append(step.model_copy(update={"figure_ids": [f.id for f in chosen]}))
    rendered: list[Figure] = []
    if used:
        doc = pymupdf.open(stream=data, filetype="pdf") if ingest.format == "pdf" else None
        try:
            for f in used.values():
                fig = _render(f, doc, store, f"{prefix}figures/{f.id}")
                if fig is not None:
                    rendered.append(fig)
        finally:
            if doc is not None:
                doc.close()
    ok = {f.id for f in rendered}
    steps = [
        s.model_copy(update={"figure_ids": [i for i in s.figure_ids if i in ok]}) for s in steps
    ]
    return section.model_copy(update={"steps": steps, "figures": rendered})


def _named(step: Step, figures: list[FoundFigure], text_of: dict[str, str]) -> list[FoundFigure]:
    """Figures the step's own words or source text point to by number."""
    words = " ".join([step.title, step.detail or "", *(text_of.get(b, "") for b in step.source)])
    named = {m.group(1).lower() for m in REFERENCE.finditer(words)}
    return [f for f in figures if f.number is not None and f.number in named]


def _render(
    f: FoundFigure, doc: pymupdf.Document | None, store: BlobStore, path: str
) -> Figure | None:
    if f.image is not None and f.content_type in IMAGE_TYPES:
        try:
            pix = pymupdf.Pixmap(f.image)
        except Exception:
            return None
        blob = f"{path}.{IMAGE_TYPES[f.content_type]}"
        store.write(blob, f.image, f.content_type)
        return Figure(id=f.id, blob=blob, width=pix.width, height=pix.height, caption=f.caption)
    if doc is None or f.page is None or f.rect is None or f.page >= doc.page_count:
        return None
    page = doc[f.page]
    clip = adjust(pymupdf.Rect(f.rect), -PAD_PT, -PAD_PT, PAD_PT, PAD_PT) & page.rect
    if clip.is_empty:
        return None
    zoom = min(LONG_SIDE_PX / max(clip.width, clip.height), 4.0)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
    blob = f"{path}.png"
    store.write(blob, pix.tobytes("png"), "image/png")
    return Figure(id=f.id, blob=blob, width=pix.width, height=pix.height, caption=f.caption)


# ---------------------------------------------------------------------------
# PDF
# ---------------------------------------------------------------------------


def _pdf_figures(ingest: IngestResult, data: bytes) -> list[FoundFigure]:
    out: list[FoundFigure] = []
    by_page: dict[int, list[str]] = {}
    for b in ingest.blocks:
        if b.page is not None and b.table is None:
            by_page.setdefault(b.page - 1, []).append(b.id)
    text_of = {b.id: b.text for b in ingest.blocks}
    answers = _answer_rects(ingest)
    previous: str | None = None
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        for number in range(doc.page_count):
            page = doc[number]
            placed = _block_rects(page, by_page.get(number, []), text_of)
            for rect in _page_figures(page, answers.get(number, [])):
                above = [(r.y1, bid) for bid, r in placed if r.y1 <= rect.y0 + 4]
                after = max(above)[1] if above else previous
                caption = _pdf_caption(rect, placed, text_of)
                if caption is None and min(rect.width, rect.height) < MIN_UNCAPTIONED_PT:
                    continue
                out.append(
                    FoundFigure(
                        id=f"fig{len(out) + 1}",
                        after_block=after,
                        caption=caption,
                        page=number,
                        rect=(rect.x0, rect.y0, rect.x1, rect.y1),
                    )
                )
            if by_page.get(number):
                previous = by_page[number][-1]
    return out


def _page_figures(page: pymupdf.Page, answers: list[pymupdf.Rect]) -> list[pymupdf.Rect]:
    area = page.rect.width * page.rect.height
    rects: list[pymupdf.Rect] = []
    for info in page.get_image_info():
        r = pymupdf.Rect(info["bbox"]) & page.rect
        if r.width * r.height < area * MAX_PAGE_SHARE:
            rects.append(r)
    drawings = page.get_drawings()
    for cluster in page.cluster_drawings(drawings=drawings):
        inside = [d for d in drawings if pymupdf.Rect(d["rect"]) in adjust(cluster, -1, -1, 1, 1)]
        # A drawing with curves is a diagram. Straight strokes alone are a table grid, an answer
        # frame or a rule, and a printed table is already in the steps as text.
        if any(item[0] == "c" for d in inside for item in d["items"]):
            rects.append(cluster)
    merged = _merge(r for r in rects if min(r.width, r.height) >= MIN_SIDE_PT)
    return [r for r in merged if not any(_share(r, a) > 0.3 for a in answers)]


def _merge(rects: Iterable[pymupdf.Rect]) -> list[pymupdf.Rect]:
    out: list[pymupdf.Rect] = []
    for r in sorted(rects, key=lambda r: (float(r.y0), float(r.x0))):
        for i, o in enumerate(out):
            if adjust(o, -MERGE_GAP_PT, -MERGE_GAP_PT, MERGE_GAP_PT, MERGE_GAP_PT).intersects(r):
                out[i] = o | r
                break
        else:
            out.append(pymupdf.Rect(r))
    return out


def _share(a: pymupdf.Rect, b: pymupdf.Rect) -> float:
    """How much of ``b`` lies inside ``a``."""
    overlap = a & b
    whole = b.width * b.height
    return 0.0 if overlap.is_empty or whole <= 0 else overlap.width * overlap.height / whole


def _answer_rects(ingest: IngestResult) -> dict[int, list[pymupdf.Rect]]:
    """Where the answer spaces are: a drawn answer frame is not a figure."""
    out: dict[int, list[pymupdf.Rect]] = {}
    for c in ingest.candidates:
        a = c.anchor
        if isinstance(a, (PdfRegionAnchor, PdfCheckboxAnchor)):
            r = a.rect
            out.setdefault(a.page, []).append(pymupdf.Rect(r.x0, r.y0, r.x1, r.y1))
    return out


def _block_rects(
    page: pymupdf.Page, ids: list[str], text_of: dict[str, str]
) -> list[tuple[str, pymupdf.Rect]]:
    """Where each text block is on the page, found by its first words."""
    out: list[tuple[str, pymupdf.Rect]] = []
    for bid in ids:
        first = text_of.get(bid, "").strip().split("\n")[0]
        snippet = re.sub(r"[_⟦⟧]+", " ", first)[:48].strip()
        if len(snippet) < 3:
            continue
        hits = page.search_for(snippet)
        if hits:
            out.append((bid, hits[0]))
    return out


def _pdf_caption(
    rect: pymupdf.Rect, placed: list[tuple[str, pymupdf.Rect]], text_of: dict[str, str]
) -> str | None:
    near = [
        (min(abs(r.y0 - rect.y1), abs(rect.y0 - r.y1)), bid)
        for bid, r in placed
        if CAPTION.match(text_of.get(bid, ""))
        and (0 <= r.y0 - rect.y1 <= CAPTION_GAP_PT or 0 <= rect.y0 - r.y1 <= CAPTION_GAP_PT)
    ]
    if not near:
        return None
    return _caption_text(text_of[min(near)[1]])


def _caption_text(text: str) -> str:
    return " ".join(text.split())[:200]


# ---------------------------------------------------------------------------
# Word
# ---------------------------------------------------------------------------

_BLIP = "{http://schemas.openxmlformats.org/drawingml/2006/main}blip"
_EMBED = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"
_EXTENT = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}extent"
_P = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p"


def _docx_figures(ingest: IngestResult, data: bytes) -> list[FoundFigure]:
    document = docx.Document(io.BytesIO(data))
    body = cast("Any", document).element.body
    block_at = {path: bid for bid, path in ingest.block_paths.items()}
    text_of = {b.id: b.text for b in ingest.blocks}
    out: list[FoundFigure] = []
    paragraphs = [el for el in body if el.tag == _P]
    previous: str | None = None
    for i, p in enumerate(paragraphs):
        own = block_at.get(ooxml.element_path(body, p))
        for blip in p.iter(_BLIP):
            rid = blip.get(_EMBED)
            part = document.part.related_parts.get(rid) if rid else None
            if part is None or part.content_type not in IMAGE_TYPES:
                continue
            extent = next(p.iter(_EXTENT), None)
            cx = int(extent.get("cx", "0")) / EMU_PER_PT if extent is not None else 0
            cy = int(extent.get("cy", "0")) / EMU_PER_PT if extent is not None else 0
            caption = _docx_caption(paragraphs, i)
            smallest = min(cx, cy)
            if smallest and smallest < MIN_SIDE_PT:
                continue
            if caption is None and smallest and smallest < MIN_UNCAPTIONED_PT:
                continue
            out.append(
                FoundFigure(
                    id=f"fig{len(out) + 1}",
                    # A picture in a paragraph of its own follows the paragraph before it.
                    after_block=own if own and text_of.get(own, "").strip() else previous,
                    caption=caption,
                    image=part.blob,
                    content_type=part.content_type,
                )
            )
        if own is not None:
            previous = own
    return out


def _docx_caption(paragraphs: list[object], i: int) -> str | None:
    for j in (i + 1, i - 1):
        if 0 <= j < len(paragraphs):
            text = "".join(t for t in paragraphs[j].itertext())  # type: ignore[attr-defined]
            if CAPTION.match(text):
                return _caption_text(text)
    return None
