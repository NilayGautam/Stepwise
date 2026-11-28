"""What the student is shown when Stepwise is unsure about an answer space (spec/Tech.md,
"What is this?" for unsure answer spaces), and the printed area under a picture on a PDF.

Both depend only on the document, so they are computed once when a section is published and
stored with the template. Crops are PNGs in the template's work folder.
"""

from __future__ import annotations

import re
from collections.abc import Iterable

import pymupdf

from stepwise_engine.pdf import raster
from stepwise_engine.pdf.ingest import widgets_of
from stepwise_engine.pipeline.build import IMAGE_CAPABLE, anchors_of
from stepwise_engine.schema import (
    Anchor,
    Candidate,
    Confidence,
    FieldSpot,
    FieldType,
    IngestResult,
    PageCrop,
    PdfCheckboxAnchor,
    PdfRegionAnchor,
    PdfWidgetAnchor,
    Rect,
    Section,
    SpotCrop,
    TemplateField,
)
from stepwise_engine.storage import BlobStore

# Context around the space: at least the text width and 60 pt above and below (spec).
CONTEXT_PT = 60.0
SIDE_MARGIN_PT = 36.0
CROP_WIDTH_PX = 1200  # wide enough to read body text on a phone or a laptop
CROP_MAX_PX = 2000
BACKDROP_LONG_PX = 1600
CONTEXT_CHARS = 360
MARKER = re.compile(r"⟦([^⟧:]+)(?::[^⟧]*)?⟧")

NOT_SURE = "Stepwise isn't sure this is a place for an answer."


def with_spots(
    section: Section,
    ingest: IngestResult,
    pdf: bytes | None,
    store: BlobStore,
    prefix: str,
) -> Section:
    """Attach a spot to every unsure field and a backdrop to every possible picture on a PDF."""
    by_anchor = {c.anchor.model_dump_json(): c for c in ingest.candidates}
    doc = pymupdf.open(stream=pdf, filetype="pdf") if pdf is not None else None
    try:
        fields = [_field(f, by_anchor, ingest, doc, store, prefix) for f in section.fields]
    finally:
        if doc is not None:
            doc.close()
    return section.model_copy(update={"fields": fields})


def _field(
    field: TemplateField,
    by_anchor: dict[str, Candidate],
    ingest: IngestResult,
    doc: pymupdf.Document | None,
    store: BlobStore,
    prefix: str,
) -> TemplateField:
    anchors = anchors_of(field)
    cands = [c for a in anchors if (c := by_anchor.get(a.model_dump_json())) is not None]
    holds_image = (
        field.type not in (FieldType.TABLE, FieldType.CHOICE)
        and field.anchor is not None
        and len(cands) == 1
        and cands[0].kind in IMAGE_CAPABLE
    )
    update: dict[str, object] = {}
    if field.confidence != Confidence.HIGH and anchors:
        reason = next((c.doubt for c in cands if c.doubt), None) or field.confidence_note
        crop = _spot_crop(doc, anchors, store, f"{prefix}spots/{field.id}.png") if doc else None
        update["spot"] = FieldSpot(
            reason=reason or NOT_SURE,
            context=_context(cands, ingest),
            crop=crop,
            can_hold_image=holds_image,
        )
    if (
        doc is not None
        and isinstance(field.anchor, PdfRegionAnchor)
        and (field.type == FieldType.IMAGE or (holds_image and "spot" in update))
    ):
        update["backdrop"] = _backdrop(
            doc, field.anchor, store, f"{prefix}backdrops/{field.id}.png"
        )
    return field.model_copy(update=update) if update else field


# ---------------------------------------------------------------------------
# Text around the space (Word manuals, and PDFs as a fallback)
# ---------------------------------------------------------------------------


def _context(cands: list[Candidate], ingest: IngestResult) -> str:
    """The surrounding paragraph or table row, with this field's space marked as ⟦⟧."""
    if not cands:
        return ""
    own = {c.id for c in cands}
    blocks = {b.id: i for i, b in enumerate(ingest.blocks)}
    first = cands[0]
    index = blocks.get(first.location)
    if index is None:
        return _mark(first.context, own)
    block = ingest.blocks[index]
    lines = block.text.split("\n")
    if block.table is not None:
        rows = [ln for ln in lines if any(f"⟦{cid}" in ln for cid in own)]
        header = next((ln for ln in lines if ln.startswith("r0:")), None)
        picked = ([header] if header and header not in rows else []) + rows[:2]
        text = "\n".join(re.sub(r"^r\d+: ", "", ln) for ln in picked)
    else:
        text = block.text
        if not MARKER.sub("", text).strip() and index > 0:
            # An empty answer area: the question is the paragraph before it.
            text = ingest.blocks[index - 1].text + "\n" + text
    return _trim(_mark(text, own))


def _mark(text: str, own: set[str]) -> str:
    def repl(m: re.Match[str]) -> str:
        if m.group(1) in own:
            return "⟦⟧"
        return "☐" if "☐" in m.group(0) else "_____"

    return MARKER.sub(repl, text)


def _trim(text: str) -> str:
    if len(text) <= CONTEXT_CHARS:
        return text
    at = max(text.find("⟦⟧"), 0)
    start = max(0, at - CONTEXT_CHARS // 2)
    end = min(len(text), start + CONTEXT_CHARS)
    return ("…" if start else "") + text[start:end].strip() + ("…" if end < len(text) else "")


# ---------------------------------------------------------------------------
# Pictures of the page (PDF manuals)
# ---------------------------------------------------------------------------


def _anchor_rects(
    doc: pymupdf.Document, anchors: Iterable[Anchor]
) -> tuple[int, pymupdf.Rect, float] | None:
    """The page, the union of the anchors' rects on it, and its skew; None if they span pages."""
    page_no: int | None = None
    union: pymupdf.Rect | None = None
    skew = 0.0
    for a in anchors:
        if isinstance(a, PdfRegionAnchor | PdfCheckboxAnchor):
            rect = pymupdf.Rect(a.rect.x0, a.rect.y0, a.rect.x1, a.rect.y1)
            page, skew = a.page, a.skew
        elif isinstance(a, PdfWidgetAnchor):
            if a.page >= doc.page_count:
                continue
            widget = next((w for w in widgets_of(doc[a.page]) if w.field_name == a.name), None)
            if widget is None:
                continue
            rect, page = pymupdf.Rect(widget.rect), a.page
        else:
            continue
        if page_no is None:
            page_no = page
        elif page != page_no:
            continue  # keep the first page's part; one picture is enough to tell
        union = rect if union is None else union | rect
    if page_no is None or union is None or page_no >= doc.page_count:
        return None
    return page_no, union, skew


def _page(doc: pymupdf.Document, number: int, skew: float) -> tuple[pymupdf.Page, object]:
    """The page as anchors see it: straightened when the scan was tilted."""
    page = doc[number]
    if not skew:
        return page, None
    straight_doc, straight = raster.straighten(page, skew)
    return straight, straight_doc


def _spot_crop(
    doc: pymupdf.Document, anchors: list[Anchor], store: BlobStore, path: str
) -> SpotCrop | None:
    found = _anchor_rects(doc, anchors)
    if found is None:
        return None
    number, rect, skew = found
    page, keep = _page(doc, number, skew)
    bounds = page.rect
    clip = (
        pymupdf.Rect(
            min(rect.x0, bounds.x0 + SIDE_MARGIN_PT),
            rect.y0 - CONTEXT_PT,
            max(rect.x1, bounds.x1 - SIDE_MARGIN_PT),
            rect.y1 + CONTEXT_PT,
        )
        & bounds
    )
    if clip.is_empty:
        return None
    zoom = min(CROP_WIDTH_PX / clip.width, CROP_MAX_PX / clip.height, 4.0)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
    store.write(path, pix.tobytes("png"), "image/png")
    del keep
    mark = rect & clip
    return SpotCrop(
        blob=path,
        width=pix.width,
        height=pix.height,
        mark=Rect(
            x0=round((mark.x0 - clip.x0) / clip.width, 4),
            y0=round((mark.y0 - clip.y0) / clip.height, 4),
            x1=round((mark.x1 - clip.x0) / clip.width, 4),
            y1=round((mark.y1 - clip.y0) / clip.height, 4),
        ),
    )


def _backdrop(
    doc: pymupdf.Document, anchor: PdfRegionAnchor, store: BlobStore, path: str
) -> PageCrop | None:
    """Exactly the region a picture is placed in, for drawing on the printed scale."""
    if anchor.page >= doc.page_count:
        return None
    page, keep = _page(doc, anchor.page, anchor.skew)
    rect = pymupdf.Rect(anchor.rect.x0, anchor.rect.y0, anchor.rect.x1, anchor.rect.y1)
    rect &= page.rect
    if rect.is_empty or rect.width < 4 or rect.height < 4:
        return None
    zoom = min(BACKDROP_LONG_PX / max(rect.width, rect.height), 4.0)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=rect, alpha=False)
    store.write(path, pix.tobytes("png"), "image/png")
    del keep
    return PageCrop(blob=path, width=pix.width, height=pix.height)
