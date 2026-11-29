"""Figures from the manual on the steps that use them (spec/Tech.md, Figures)."""

from __future__ import annotations

import io
from pathlib import Path

import pymupdf
import pytest
from docx import Document
from docx.shared import Pt
from pydantic import BaseModel

from stepwise_engine.docx.ingest import ingest_docx
from stepwise_engine.llm.dev_fake import DevFakeGateway
from stepwise_engine.llm.gateway import (
    ModelChoice,
    ModelRequest,
    ModelResult,
    ProviderError,
)
from stepwise_engine.pdf.ingest import ingest_pdf
from stepwise_engine.pipeline.figures import (
    FoundFigure,
    find_figures,
    in_span,
    pick_figures,
    with_figures,
)
from stepwise_engine.pipeline.llm_models import LlmFigurePicks, LlmFigureUse
from stepwise_engine.schema import (
    IngestResult,
    Phase,
    Provider,
    Section,
    Step,
    StepKind,
    Usage,
)
from stepwise_engine.storage import LocalBlobStore
from tests.helpers import sample_png


def _diagram(page: pymupdf.Page, top: float, caption: str | None) -> None:
    page.draw_circle((300, top + 60), 50)
    page.draw_bezier((200, top + 110), (250, top), (350, top + 120), (400, top + 10))
    if caption:
        page.insert_text((200, top + 140), caption, fontsize=10)


def _pdf(*, frame: bool = False) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 72), "Set up the apparatus as shown in Figure 1.", fontsize=11)
    _diagram(page, 90, "Figure 1. The apparatus")
    page.insert_text((72, 270), "Record the angle of the beam.", fontsize=11)
    _diagram(page, 290, "Figure 2. The beam")
    page.insert_text((72, 470), "Note the reading.", fontsize=11)
    _diagram(page, 490, None)  # uncaptioned but large: still a figure
    page.draw_circle((540, 800), 10)  # an icon: too small to be a figure
    if frame:
        page.draw_rect(pymupdf.Rect(72, 680, 520, 780))  # a straight-line answer frame
    out = doc.tobytes()
    doc.close()
    return out


def _docx(pictures: list[list[tuple[int, int]]], captions: list[str | None]) -> bytes:
    """One paragraph per entry, holding pictures of the given (width, height) in points, each
    followed by its caption paragraph when it has one."""
    d = Document()
    d.add_paragraph("Assemble the circuit.")
    for sizes, caption in zip(pictures, captions, strict=True):
        d.add_paragraph("Then look at this.")
        p = d.add_paragraph()
        for w, h in sizes:
            p.add_run().add_picture(io.BytesIO(sample_png()), width=Pt(w), height=Pt(h))
        if caption:
            d.add_paragraph(caption)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _step(sid: str, title: str, source: list[str] | None = None) -> Step:
    return Step(id=sid, section_id="s1", kind=StepKind.ACTION, title=title, source=source or [])


def _section(*steps: Step) -> Section:
    return Section(
        id="s1",
        index=0,
        title="Procedure",
        phase=Phase.IN_LAB,
        summary="",
        fields=[],
        steps=list(steps),
    )


def _image_figure(fid: str, caption: str | None) -> FoundFigure:
    return FoundFigure(
        id=fid, after_block=None, caption=caption, image=sample_png(), content_type="image/png"
    )


class PickGateway:
    """A stand-in for the figure model: answers with fixed picks, or fails."""

    def __init__(self, uses: list[tuple[str, str]] | None = None, fail: bool = False) -> None:
        self.uses = uses or []
        self.fail = fail
        self.calls = 0

    @property
    def choice(self) -> ModelChoice:
        return DevFakeGateway().choice

    def validate_key(self) -> None:
        return None

    def generate[T: BaseModel](self, request: ModelRequest[T]) -> ModelResult[T]:
        self.calls += 1
        if self.fail:
            msg = "overloaded"
            raise ProviderError(msg)
        output = LlmFigurePicks(uses=[LlmFigureUse(step=s, figure=f) for s, f in self.uses])
        usage = Usage(provider=Provider.ANTHROPIC, model="stub")
        return ModelResult(output=output, usage=usage)  # type: ignore[arg-type]


# --- Finding figures ------------------------------------------------------------------------


def test_pdf_finds_curved_diagrams_with_captions_and_skips_icons() -> None:
    data = _pdf()
    figures = find_figures(ingest_pdf(data), data)
    assert [f.caption for f in figures] == [
        "Figure 1. The apparatus",
        "Figure 2. The beam",
        None,
    ]
    assert [f.number for f in figures] == ["1", "2", None]


def test_pdf_straight_line_frame_is_not_a_figure() -> None:
    data = _pdf(frame=True)
    assert len(find_figures(ingest_pdf(data), data)) == 3


def test_pdf_figures_sit_after_the_text_above_them() -> None:
    data = _pdf()
    ingest = ingest_pdf(data)
    figures = find_figures(ingest, data)
    text_of = {b.id: b.text for b in ingest.blocks}
    assert "Set up the apparatus" in text_of[figures[0].after_block or ""]
    assert "Record the angle" in text_of[figures[1].after_block or ""]
    first, last = ingest.blocks[0].id, ingest.blocks[-1].id
    assert len(in_span(figures, ingest, (first, last))) == 3


def test_docx_small_uncaptioned_picture_is_a_logo_and_tiny_one_an_icon() -> None:
    data = _docx(
        [[(300, 200)], [(80, 60)], [(80, 60)], [(30, 30)]],
        ["Figure 1. The circuit", None, "Figure 2. A meter", "Figure 3. An icon"],
    )
    figures = find_figures(ingest_docx(data), data)
    assert [f.caption for f in figures] == ["Figure 1. The circuit", "Figure 2. A meter"]


def test_docx_judges_each_picture_in_a_paragraph_by_its_own_size() -> None:
    # An icon beside a diagram is not a figure; a diagram after an icon is.
    for sizes in ([(300, 200), (20, 20)], [(20, 20), (300, 200)]):
        data = _docx([sizes], [None])
        assert len(find_figures(ingest_docx(data), data)) == 1


def test_unreadable_document_has_no_figures() -> None:
    ingest = IngestResult(
        format="pdf", page_count=1, blocks=[], candidates=[], tables=[], block_paths={}
    )
    assert find_figures(ingest, b"not a pdf") == []


# --- Choosing and attaching -----------------------------------------------------------------


def _empty_ingest() -> IngestResult:
    return IngestResult(
        format="docx", page_count=1, blocks=[], candidates=[], tables=[], block_paths={}
    )


def test_a_figure_the_step_names_is_attached_without_the_model(tmp_path: Path) -> None:
    figures = [_image_figure("fig1", "Figure 1. A"), _image_figure("fig2", "Fig. 2 B")]
    section = _section(_step("st1", "Connect the leads as in fig. 2"), _step("st2", "Wait"))
    gateway = PickGateway()
    picked = pick_figures(section, figures[1:], _empty_ingest(), gateway, [], "Lab")
    assert gateway.calls == 0
    out = with_figures(picked, _empty_ingest(), figures, b"", LocalBlobStore(tmp_path), "t/")
    assert [s.figure_ids for s in out.steps] == [["fig2"], []]
    assert [f.id for f in out.figures] == ["fig2"]
    assert (tmp_path / out.figures[0].blob).read_bytes() == figures[1].image


def test_at_most_two_figures_per_step(tmp_path: Path) -> None:
    figures = [_image_figure(f"fig{i}", f"Figure {i}. X") for i in (1, 2, 3)]
    section = _section(_step("st1", "Compare Figure 1, Figure 2 and Figure 3"))
    out = with_figures(section, _empty_ingest(), figures, b"", LocalBlobStore(tmp_path), "t/")
    assert out.steps[0].figure_ids == ["fig1", "fig2"]
    assert len(out.figures) == 2


def test_model_picks_attach_only_open_figures_once(tmp_path: Path) -> None:
    figures = [_image_figure("fig1", None), _image_figure("fig2", None)]
    section = _section(_step("st1", "Mount the lens"), _step("st2", "Focus"))
    gateway = PickGateway([("st1", "fig1"), ("st2", "fig1"), ("st2", "fig9")])
    usage: list[Usage] = []
    picked = pick_figures(section, figures, _empty_ingest(), gateway, usage, "Lab")
    assert gateway.calls == 1
    assert len(usage) == 1
    out = with_figures(picked, _empty_ingest(), figures, b"", LocalBlobStore(tmp_path), "t/")
    assert [s.figure_ids for s in out.steps] == [["fig1"], []]
    assert [f.id for f in out.figures] == ["fig1"]


def test_failed_figure_call_publishes_the_section_without_figures(tmp_path: Path) -> None:
    figures = [_image_figure("fig1", None)]
    section = _section(_step("st1", "Mount the lens"))
    picked = pick_figures(section, figures, _empty_ingest(), PickGateway(fail=True), [], "Lab")
    out = with_figures(picked, _empty_ingest(), figures, b"", LocalBlobStore(tmp_path), "t/")
    assert out.steps[0].figure_ids == []
    assert out.figures == []


def test_a_picture_that_cannot_be_decoded_is_left_out(tmp_path: Path) -> None:
    broken = FoundFigure(
        id="fig1", after_block=None, caption="Figure 1. A", image=b"junk", content_type="image/png"
    )
    figures = [broken, _image_figure("fig2", "Figure 2. B")]
    section = _section(_step("st1", "See Figure 1 and Figure 2"))
    out = with_figures(section, _empty_ingest(), figures, b"", LocalBlobStore(tmp_path), "t/")
    assert out.steps[0].figure_ids == ["fig2"]
    assert [f.id for f in out.figures] == ["fig2"]


def test_a_pdf_region_that_fails_to_render_is_left_out(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = _pdf()
    ingest = ingest_pdf(data)
    figures = find_figures(ingest, data)

    def fail(*args: object, **kwargs: object) -> None:
        raise RuntimeError("pixmap failed")

    monkeypatch.setattr(pymupdf.Page, "get_pixmap", fail)
    section = _section(_step("st1", "See Figure 1"))
    out = with_figures(section, ingest, figures, data, LocalBlobStore(tmp_path), "t/")
    assert out.steps[0].figure_ids == []
    assert out.figures == []


def test_a_store_failure_is_not_hidden(tmp_path: Path) -> None:
    class BrokenStore(LocalBlobStore):
        def write(self, path: str, data: bytes, content_type: str) -> None:
            raise OSError("store unavailable")

    figures = [_image_figure("fig1", "Figure 1. A")]
    section = _section(_step("st1", "See Figure 1"))
    with pytest.raises(OSError, match="store unavailable"):
        with_figures(section, _empty_ingest(), figures, b"", BrokenStore(tmp_path), "t/")


def test_pdf_figure_named_in_source_text_is_rendered(tmp_path: Path) -> None:
    data = _pdf()
    ingest = ingest_pdf(data)
    figures = find_figures(ingest, data)
    source = next(b.id for b in ingest.blocks if "Set up the apparatus" in b.text)
    section = _section(_step("st1", "Set up the apparatus", [source]))
    out = with_figures(section, ingest, figures, data, LocalBlobStore(tmp_path), "t/")
    assert out.steps[0].figure_ids == [figures[0].id]
    fig = out.figures[0]
    assert fig.caption == "Figure 1. The apparatus"
    assert (tmp_path / fig.blob).read_bytes().startswith(b"\x89PNG")
    assert 0 < max(fig.width, fig.height) <= 1400
