"""Unsure answer spaces: ingest's doubt, the field's confidence, and what the student is shown."""

from __future__ import annotations

from pathlib import Path

import pymupdf
import pytest

from stepwise_engine.docx.ingest import ingest_docx
from stepwise_engine.pdf.ingest import DOUBT_OUTLINE, ingest_pdf
from stepwise_engine.pipeline.build import Published, build_section
from stepwise_engine.pipeline.llm_models import LlmField, LlmSection, LlmStep, LlmTable, LlmUnused
from stepwise_engine.pipeline.spots import with_spots
from stepwise_engine.schema import (
    CandidateKind,
    Confidence,
    IngestResult,
    OutlineSection,
    Phase,
    Section,
)
from stepwise_engine.storage import LocalBlobStore


def _field(**overrides: object) -> LlmField:
    base: dict[str, object] = {
        "key": "answer",
        "label": "Answer",
        "type": "text",
        "kind": "response",
        "required": True,
        "confidence": "high",
        "confidence_note": "",
        "candidate": "",
        "insert_after": "",
        "unit": "",
        "unit_printed": False,
        "decimals": -1,
        "formula": "",
        "source": [],
    }
    base.update(overrides)
    return LlmField.model_validate(base)


def _whole(ingest: IngestResult) -> OutlineSection:
    return OutlineSection(
        title="All",
        phase=Phase.IN_LAB,
        start_block=ingest.blocks[0].id,
        end_block=ingest.blocks[-1].id,
        summary="",
    )


def _section(ingest: IngestResult, fields: list[LlmField], tables: list[LlmTable] | None = None):
    used = {f.candidate for f in fields}
    for t in tables or []:
        used |= {
            c.candidate
            for info in ingest.tables
            if info.id == t.table
            for c in info.cells
            if c.candidate
        }
    raw = LlmSection(
        fields=fields,
        choices=[],
        tables=tables or [],
        steps=[
            LlmStep(
                key="st",
                kind="input",
                title="Do it",
                detail="",
                safety="",
                materials=[],
                fields=[f.key for f in fields],
                source=[],
                duration_minutes=0,
                during_wait="",
            )
        ],
        unused_candidates=[
            LlmUnused(candidate=c.id, reason="not used in this test")
            for c in ingest.candidates
            if c.id not in used
        ],
    )
    section, errors = build_section(
        raw, index=0, ingest=ingest, outline_section=_whole(ingest), published=Published()
    )
    assert errors == []
    return section


def _sketch_page() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=612, height=792)
    page.insert_text((72, 100), "1. Sketch the apparatus you used.", fontsize=11)
    page.draw_rect(pymupdf.Rect(72, 120, 540, 400), color=(0, 0, 0), width=1, radius=0.05)
    page.insert_text((72, 440), "2. Record the room temperature.", fontsize=11)
    data = doc.tobytes()
    doc.close()
    return data


@pytest.fixture(scope="module")
def sketch() -> tuple[bytes, IngestResult]:
    data = _sketch_page()
    return data, ingest_pdf(data)


def test_a_rounded_frame_is_a_doubtful_drawing_area(sketch: tuple[bytes, IngestResult]) -> None:
    _, ingest = sketch
    boxes = [c for c in ingest.candidates if c.kind == CandidateKind.BOX]
    assert len(boxes) == 1
    assert boxes[0].doubt == DOUBT_OUTLINE
    assert "unsure:" not in ingest.candidates[0].context  # the reason goes to the view, not here


def test_a_doubtful_space_is_never_published_as_high_confidence(
    sketch: tuple[bytes, IngestResult],
) -> None:
    _, ingest = sketch
    box = next(c for c in ingest.candidates if c.kind == CandidateKind.BOX)
    section = _section(ingest, [_field(key="sketch", candidate=box.id, confidence="high")])
    field = section.fields[0]
    assert field.confidence == Confidence.MEDIUM
    assert field.confidence_note == DOUBT_OUTLINE


def test_unsure_pdf_space_gets_a_page_crop_and_a_backdrop(
    sketch: tuple[bytes, IngestResult], tmp_path: Path
) -> None:
    data, ingest = sketch
    box = next(c for c in ingest.candidates if c.kind == CandidateKind.BOX)
    store = LocalBlobStore(tmp_path)
    section = with_spots(
        _section(ingest, [_field(key="sketch", candidate=box.id)]), ingest, data, store, "work/t/"
    )
    spot = section.fields[0].spot
    assert spot is not None
    assert spot.reason == DOUBT_OUTLINE
    assert spot.can_hold_image
    assert spot.crop is not None
    assert store.exists(spot.crop.blob)
    m = spot.crop.mark
    assert 0 <= m.x0 < m.x1 <= 1
    assert 0 <= m.y0 < m.y1 <= 1
    # 60 pt of context above and below a 272 pt frame: the frame fills most of the height.
    assert 0.1 < m.y0 < 0.25
    assert 0.75 < m.y1 < 0.9
    # The crop is a readable picture of the page around the frame.
    pix = pymupdf.Pixmap(store.read(spot.crop.blob))
    assert (pix.width, pix.height) == (spot.crop.width, spot.crop.height)
    assert pix.width >= 1000
    backdrop = section.fields[0].backdrop
    assert backdrop is not None
    assert abs(backdrop.width / backdrop.height - (468 - 8) / (280 - 8)) < 0.02


def test_sure_fields_get_no_spot_and_images_get_a_backdrop(
    sketch: tuple[bytes, IngestResult], tmp_path: Path
) -> None:
    data, ingest = sketch
    box = next(c for c in ingest.candidates if c.kind == CandidateKind.BOX)
    raw = _section(ingest, [_field(key="sketch", type="image", candidate=box.id)])
    sure = raw.model_copy(
        update={"fields": [raw.fields[0].model_copy(update={"confidence": Confidence.HIGH})]}
    )
    out = with_spots(sure, ingest, data, LocalBlobStore(tmp_path), "work/t/")
    assert out.fields[0].spot is None
    assert out.fields[0].backdrop is not None


@pytest.fixture(scope="module")
def titration(manuals: Path) -> IngestResult:
    return ingest_docx((manuals / "chem-titration.docx").read_bytes())


def _docx_spots(ingest: IngestResult, section: Section, tmp_path: Path) -> Section:
    return with_spots(section, ingest, None, LocalBlobStore(tmp_path), "work/t/")


def test_word_spot_shows_the_question_with_the_space_marked(
    titration: IngestResult, tmp_path: Path
) -> None:
    section = _docx_spots(
        titration,
        _section(titration, [_field(key="why", candidate="c5", confidence="low")]),
        tmp_path,
    )
    spot = section.fields[0].spot
    assert spot is not None
    assert spot.crop is None
    assert spot.can_hold_image  # an answer area can take a sketch
    assert spot.context.startswith("2. Explain why the indicator")
    assert spot.context.endswith("⟦⟧")


def test_word_inline_blank_cannot_become_a_picture(titration: IngestResult, tmp_path: Path) -> None:
    section = _docx_spots(
        titration,
        _section(titration, [_field(key="mass", candidate="c4", confidence="medium")]),
        tmp_path,
    )
    spot = section.fields[0].spot
    assert spot is not None
    assert not spot.can_hold_image
    assert spot.context == "1. What is the molar mass of KHP (KHC8H4O4)? ⟦⟧ g/mol"
