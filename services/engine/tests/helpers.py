"""Helpers for round-trip tests: fill every candidate with a sample value."""

from __future__ import annotations

import pymupdf

from stepwise_engine.render.plan import CheckWrite, ImageWrite, TextWrite, Write
from stepwise_engine.schema import Candidate, CandidateKind, IngestResult


def sample_png(width: int = 400, height: int = 250) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=width, height=height)
    page.draw_line((40, height - 30), (width - 20, height - 30))
    page.draw_line((40, height - 30), (40, 20))
    for i in range(5):
        page.draw_circle((60 + 60 * i, height - 50 - 30 * i), 4, fill=(0, 0, 0))
    return page.get_pixmap(dpi=72).tobytes("png")


def is_checkbox(c: Candidate) -> bool:
    return c.kind == CandidateKind.CHECKBOX or (
        c.kind == CandidateKind.FORM_FIELD
        and getattr(c.anchor, "widget_type", "") in ("checkbox", "radio")
    )


def sample_value(c: Candidate) -> str:
    if c.capacity == "long":
        return f"Answer for {c.id}: the results agree within experimental uncertainty."
    return f"{c.id}-{len(c.id) * 1.25:.2f}"


def fill_all(ingest: IngestResult) -> list[Write]:
    """One write per candidate: check boxes, images into boxes, text everywhere else."""
    writes: list[Write] = []
    png = sample_png()
    for c in ingest.candidates:
        if is_checkbox(c):
            writes.append(CheckWrite(c.id, c.anchor))
        elif c.kind == CandidateKind.BOX:
            writes.append(ImageWrite(c.id, c.anchor, png, "image/png", 400, 250))
        else:
            writes.append(TextWrite(c.id, c.anchor, sample_value(c), c.capacity == "long"))
    return writes
