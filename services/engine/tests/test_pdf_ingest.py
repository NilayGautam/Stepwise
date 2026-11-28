"""PDF answer-space detection on page patterns found in real course manuals.

Each case reproduces, in miniature, a page from the real-manual corpus that was misread:
graph paper read as hundreds of checkboxes, scans with an invisible OCR layer read as typed
pages, gray "leave blank" cells offered as inputs, heading rules and figure lines read as
blanks, and slivers between doubled table rules read as cells.
"""

from __future__ import annotations

import itertools
from collections import Counter

import pymupdf

from stepwise_engine.pdf import raster
from stepwise_engine.pdf.ingest import ingest_pdf
from stepwise_engine.pdf.render import render_pdf
from stepwise_engine.render.plan import ImageWrite
from stepwise_engine.schema import CandidateKind, IngestResult, PdfRegionAnchor, Rect

from .helpers import fill_all, sample_png


def _ingest(doc: pymupdf.Document) -> IngestResult:
    return ingest_pdf(doc.tobytes())


def _kinds(result: IngestResult) -> Counter[CandidateKind]:
    return Counter(c.kind for c in result.candidates)


def test_graph_paper_is_one_drawing_area_not_checkboxes() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 60), "Plot volume against mass on the grid below.", fontsize=11)
    for row in range(20):
        for col in range(25):
            x, y = 72 + col * 14.5, 90 + row * 14.5
            page.draw_rect(pymupdf.Rect(x, y, x + 14.5, y + 14.5), color=(0.6, 0.6, 0.6), width=0.5)
    # A real checkbox on the same page, standing apart, is still a checkbox.
    page.draw_rect(pymupdf.Rect(72, 420, 82, 430), width=0.8)
    page.insert_text((88, 429), "I labelled both axes", fontsize=11)

    result = _ingest(doc)
    kinds = _kinds(result)
    assert kinds[CandidateKind.CHECKBOX] == 1
    boxes = [c for c in result.candidates if c.kind == CandidateKind.BOX]
    assert len(boxes) == 1
    assert boxes[0].capacity == "image"
    assert "graph paper" in boxes[0].context


def test_scan_with_invisible_ocr_layer_is_read_as_a_scan() -> None:
    # Draw a typed page, photograph it into an image, then lay invisible text over it the way
    # scanner apps do.
    typed = pymupdf.open()
    tp = typed.new_page()
    tp.insert_text((72, 100), "Mass of the beaker:", fontsize=12)
    tp.draw_line((190, 102), (330, 102), width=1)
    tp.insert_text((336, 100), "g", fontsize=12)
    image = tp.get_pixmap(dpi=200, colorspace=pymupdf.csGRAY).tobytes("png")

    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_image(page.rect, stream=image)
    page.insert_text((72, 100), "Mass of the beaker: g", fontsize=12, render_mode=3)

    result = _ingest(doc)
    blanks = [c for c in result.candidates if c.kind == CandidateKind.BLANK]
    assert len(blanks) == 1
    assert "beaker" in blanks[0].context


def _table(page: pymupdf.Page, x: float, y: float, widths: list[float], rows: int) -> None:
    h = 24.0
    xs = [x]
    for w in widths:
        xs.append(xs[-1] + w)
    for r in range(rows + 1):
        page.draw_line((xs[0], y + r * h), (xs[-1], y + r * h), width=0.8)
    for cx in xs:
        page.draw_line((cx, y), (cx, y + rows * h), width=0.8)


def test_shaded_cells_are_not_inputs() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    _table(page, 72, 100, [100, 100, 100], 3)
    page.insert_text((78, 116), "Measurement", fontsize=10)
    page.insert_text((178, 116), "mass (g)", fontsize=10)
    page.insert_text((278, 116), "length (cm)", fontsize=10)
    page.insert_text((78, 140), "offset", fontsize=10)
    page.insert_text((78, 164), "1", fontsize=10)
    # The manual grays out the mass offset: there is nothing to measure there.
    page.draw_rect(pymupdf.Rect(172.5, 124.5, 271.5, 147.5), fill=(0.7, 0.7, 0.7), width=0)

    result = _ingest(doc)
    cells = [c for c in result.candidates if c.kind == CandidateKind.EMPTY_CELL]
    assert len(cells) == 3  # offset length, trial-1 mass, trial-1 length
    assert all(not (c.row == 1 and c.col == 1) for c in cells)


def test_heading_rule_is_not_a_blank_but_a_labelled_line_is() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 100), "DATA", fontsize=14)
    page.draw_line((72, 103), (540, 103), width=0.6)
    page.insert_text((72, 130), "Record your measurements below.", fontsize=11)
    page.insert_text((72, 170), "Name:", fontsize=11)
    page.draw_line((110, 172), (300, 172), width=0.6)

    result = _ingest(doc)
    blanks = [c for c in result.candidates if c.kind == CandidateKind.BLANK]
    assert len(blanks) == 1
    assert "Name" in blanks[0].context


def test_figure_lines_are_not_blanks() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 80), "Figure 1.3 The Vernier scale", fontsize=10)
    # A scale: a long base line with tick marks standing on it.
    page.draw_line((72, 160), (400, 160), width=0.8)
    for i in range(33):
        x = 72 + i * 10
        page.draw_line((x, 160), (x, 148 if i % 5 else 140), width=0.8)

    result = _ingest(doc)
    assert _kinds(result)[CandidateKind.BLANK] == 0


def test_slivers_between_doubled_rules_are_not_cells() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    _table(page, 72, 100, [150, 150], 3)
    # Doubled rules 3pt apart under the header make a sliver "row".
    page.draw_line((72, 127), (372, 127), width=0.8)
    page.insert_text((78, 116), "Quantity", fontsize=10)
    page.insert_text((228, 116), "Value", fontsize=10)
    page.insert_text((78, 145), "mass of filter paper", fontsize=10)
    page.insert_text((78, 169), "mass of product", fontsize=10)

    result = _ingest(doc)
    cells = [c for c in result.candidates if c.kind == CandidateKind.EMPTY_CELL]
    assert len(cells) == 2


def test_drawings_off_the_page_are_ignored() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 100), "Name:", fontsize=11)
    page.draw_line((110, 102), (300, 102), width=0.6)
    # Leftover artwork above the visible page, as in a manual assembled from slides.
    page.draw_line((90, -60), (220, -60), width=0.6)

    result = _ingest(doc)
    blanks = [c for c in result.candidates if c.kind == CandidateKind.BLANK]
    assert len(blanks) == 1
    assert blanks[0].anchor.rect.y0 > 0  # type: ignore[union-attr]


def _scan(typed: pymupdf.Document, tilt: float = 0.0, paper: float = 1.0) -> pymupdf.Document:
    """Print a typed page on paper of the given gray, scan it, and tilt the scan by ``tilt``
    degrees (positive: lines fall to the right)."""
    page = typed[0]
    if paper < 1.0:
        tinted = pymupdf.open()
        tp = tinted.new_page(width=page.rect.width, height=page.rect.height)
        tp.draw_rect(tp.rect, fill=(paper, paper, paper * 0.92), width=0)
        tp.show_pdf_page(tp.rect, typed, 0)
        page = tp
    image = page.get_pixmap(dpi=200, colorspace=pymupdf.csGRAY).tobytes("png")
    scan = pymupdf.open()
    sp = scan.new_page(width=page.rect.width, height=page.rect.height)
    sp.insert_image(sp.rect, stream=image)
    if not tilt:
        return scan
    tilted_doc, _ = raster.straighten(sp, -tilt)
    out = pymupdf.open()
    out.insert_pdf(tilted_doc)
    return out


def _data_sheet() -> pymupdf.Document:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 80), "Mass of the beaker:", fontsize=12)
    page.draw_line((190, 82), (330, 82), width=1)
    page.insert_text((336, 80), "g", fontsize=12)
    _table(page, 72, 120, [140, 140, 140], 4)
    for i, head in enumerate(("Trial", "Time (s)", "Length (cm)")):
        page.insert_text((78 + 140 * i, 137), head, fontsize=11)
    for r in range(3):
        page.insert_text((78, 161 + 24 * r), str(r + 1), fontsize=11)
    return doc


def test_tilted_scan_is_read_straight_and_answers_follow_the_tilt() -> None:
    scan = _scan(_data_sheet(), tilt=1.2)
    data = scan.tobytes()
    result = ingest_pdf(data)
    cells = [c for c in result.candidates if c.kind == CandidateKind.EMPTY_CELL]
    assert len(cells) == 6
    assert all(abs(c.anchor.skew - 1.2) <= 0.1 for c in result.candidates)  # type: ignore[union-attr]
    out, issues = render_pdf(data, fill_all(result))
    assert issues == []
    # Answers in one table row rise or fall with the tilted rules, not straight across.
    words: list[tuple[float, float, float, float, str]] = [
        (float(w[0]), float(w[1]), float(w[2]), float(w[3]), str(w[4]))
        for w in pymupdf.open(stream=out)[0].get_text("words")
    ]
    row = sorted((c for c in cells if c.row == 1), key=lambda c: c.col or 0)
    left, right = row[0], row[-1]

    def top_of(cell_id: str) -> float:
        return next(w[1] for w in words if w[4].startswith(f"{cell_id}-"))

    assert top_of(right.id) > top_of(left.id) + 1.0  # positive tilt: further right is lower


def test_old_paper_scan_finds_faint_broken_tables_and_dotted_lines() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    faint = (0.55, 0.55, 0.55)
    # Hand-ruled table: every rule stops short of the crossings.
    xs, ys = [72, 200, 330, 460], [100, 124, 148, 172, 196]
    for y in ys:
        for a, b in itertools.pairwise(xs):
            page.draw_line((a + 3, y), (b - 3, y), color=faint, width=0.8)
    for x in xs:
        for a, b in itertools.pairwise(ys):
            page.draw_line((x, a + 3), (x, b - 3), color=faint, width=0.8)
    for i, head in enumerate(("Length (cm)", "Trial 1", "Trial 2")):
        page.insert_text((xs[i] + 8, 116), head, fontsize=10)
    # A dashed fill-in line, the way old manuals print them.
    page.insert_text((72, 260), "Length of pendulum, l", fontsize=11)
    for x in range(190, 360, 6):
        page.draw_line((x, 260), (x + 3.5, 260), width=0.8)
    page.insert_text((364, 260), "cm.", fontsize=11)

    result = _ingest(_scan(doc, paper=0.84))
    kinds = _kinds(result)
    assert kinds[CandidateKind.EMPTY_CELL] == 9
    blanks = [c for c in result.candidates if c.kind == CandidateKind.BLANK]
    assert len(blanks) == 1
    assert "pendulum" in blanks[0].context


def test_scale_drawn_as_a_frame_is_one_drawing_area() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 80), "Draw the spectrum as seen through the spectroscope.", fontsize=10)
    frame = pymupdf.Rect(72, 110, 300, 140)
    page.draw_rect(frame, width=0.8, radius=0.15)
    for i in range(46):
        x = 78 + i * 4.8
        page.draw_line((x, 132), (x, 124 if i % 5 else 118), width=0.5)
    page.insert_text((310, 128), "Argon", fontsize=10)

    result = _ingest(doc)
    kinds = _kinds(result)
    assert kinds[CandidateKind.BLANK] == 0
    boxes = [c for c in result.candidates if c.kind == CandidateKind.BOX]
    assert len(boxes) == 1
    assert boxes[0].capacity == "image"


def test_graph_axes_and_hidden_lines_are_not_blanks() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 80), "Energy level diagram", fontsize=11)
    page.draw_line((90, 110), (90, 250), width=0.8)  # y axis
    page.draw_line((90, 250), (300, 250), width=0.8)  # x axis
    # A line covered by a white box, as in manuals assembled from slides.
    page.draw_line((90, 320), (300, 320), width=0.8)
    page.draw_rect(pymupdf.Rect(80, 310, 320, 330), color=None, fill=(1, 1, 1), width=0)
    page.insert_text((72, 380), "Name:", fontsize=11)
    page.draw_line((110, 382), (300, 382), width=0.6)

    result = _ingest(doc)
    blanks = [c for c in result.candidates if c.kind == CandidateKind.BLANK]
    assert len(blanks) == 1
    assert "Name" in blanks[0].context


def test_centered_title_between_rules_is_not_blanks() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.draw_line((72, 60), (540, 60), width=0.8)
    title = "Experiment 2: Graphing Data"
    width = pymupdf.get_text_length(title, fontname="helv", fontsize=16)
    page.insert_text(((612 - width) / 2, 82), title, fontsize=16)
    page.draw_line((72, 88), (540, 88), width=0.8)
    page.insert_text((72, 120), "Scientists answer questions by doing experiments.", fontsize=11)

    assert _kinds(_ingest(doc))[CandidateKind.BLANK] == 0


def test_question_followed_by_blank_lines_gets_an_answer_space() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    # Exported documents keep the empty paragraphs left for the answer as blank text lines.
    page.insert_text(
        (72, 100), "Why do smaller cells diffuse faster?\n \n \n \n \n \n", fontsize=11
    )
    page.insert_text((72, 220), "2.3 Complex Carbohydrates", fontsize=14)

    spaces = [c for c in _ingest(doc).candidates if c.kind == CandidateKind.SPACE]
    assert len(spaces) == 1
    assert "smaller cells" in spaces[0].context


def test_no_answer_space_over_a_picture() -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 100), "Choose a Scatter plot. (See example below.)", fontsize=11)
    page.insert_image(pymupdf.Rect(72, 120, 400, 320), stream=sample_png())
    page.insert_text((72, 360), "Your graph must include a title.", fontsize=11)

    assert _kinds(_ingest(doc))[CandidateKind.SPACE] == 0


def test_a_picture_on_a_tilted_scan_turns_with_the_page() -> None:
    """A drawing is made over the straightened region, so it must be turned back like text."""
    scan = _scan(_data_sheet(), tilt=1.5)
    data = scan.tobytes()
    line = pymupdf.open()
    lp = line.new_page(width=400, height=40)
    lp.draw_line((0, 20), (400, 20), width=3, color=(0, 0, 0))
    png = lp.get_pixmap(dpi=144).tobytes("png")
    anchor = PdfRegionAnchor(page=0, rect=Rect(x0=100, y0=500, x1=500, y1=540), skew=1.5)
    out, issues = render_pdf(data, [ImageWrite("f", anchor, png, "image/png", 800, 80)])
    assert issues == []
    pix = pymupdf.open(stream=out)[0].get_pixmap(dpi=72, colorspace=pymupdf.csGRAY)

    def ink_y(x: int) -> float:
        ys = [y for y in range(480, 580) if pix.pixel(x, y)[0] < 100]
        assert ys, f"no line at x={x}"
        return sum(ys) / len(ys)

    # Positive tilt: further right is lower, by about tan(1.5 deg) * 360 pt = 9.4 pt.
    drop = ink_y(480) - ink_y(120)
    assert 7.0 < drop < 12.0
