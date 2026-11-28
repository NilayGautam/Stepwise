"""Drawings made over a printed area (spec/Tech.md, Drawing pad and drawing areas).

The drawing pad exports only the student's strokes, as a transparent PNG with the printed area's
shape. Written back, it must cover that area exactly and leave the printed scale visible.
"""

from __future__ import annotations

import io

import pymupdf
from docx import Document

from stepwise_engine.docx.render import render_docx
from stepwise_engine.pdf.render import render_pdf
from stepwise_engine.render.plan import ImageWrite
from stepwise_engine.schema import DocxParagraphAnchor, PdfRegionAnchor, Rect

AREA = pymupdf.Rect(100, 100, 400, 250)  # 2:1, like a printed scale
RED = (220, 30, 30)


def _strokes_png(width: int = 600, height: int = 300) -> bytes:
    """Transparent, with a red band across the middle and red marks in the four corners."""
    marks = [pymupdf.IRect(0, height // 2 - 8, width, height // 2 + 8)] + [
        pymupdf.IRect(x, y, x + 12, y + 12)
        for x, y in ((0, 0), (width - 12, 0), (0, height - 12), (width - 12, height - 12))
    ]
    rgb = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, width, height), False)
    rgb.clear_with(255)
    alpha = bytearray(width * height)
    for m in marks:
        rgb.set_rect(m, RED)
        for y in range(m.y0, m.y1):
            alpha[y * width + m.x0 : y * width + m.x1] = b"\xff" * m.width
    pix = pymupdf.Pixmap(rgb, 1)
    pix.set_alpha(bytes(alpha))
    return pix.tobytes("png")


def _printed_scale() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=500, height=400)
    page.insert_text((100, 90), "Draw the emission spectrum on the scale below.", fontsize=10)
    page.draw_rect(AREA, color=(0, 0, 0), width=1)
    for i in range(11):  # tick marks every 30 pt
        x = AREA.x0 + 30 * i
        page.draw_line((x, AREA.y1 - 12), (x, AREA.y1), color=(0, 0, 0), width=1)
    page.draw_line((AREA.x0, 125), (AREA.x1, 125), color=(0, 0, 0), width=2)
    return doc.tobytes()


def _pixel(pix: pymupdf.Pixmap, x: float, y: float) -> tuple[int, ...]:
    return tuple(pix.pixel(round(x * 2), round(y * 2)))


def test_transparent_drawing_fills_the_area_and_keeps_the_print() -> None:
    anchor = PdfRegionAnchor(page=0, rect=Rect(x0=AREA.x0, y0=AREA.y0, x1=AREA.x1, y1=AREA.y1))
    out, issues = render_pdf(
        _printed_scale(), [ImageWrite("s1_spectrum", anchor, _strokes_png(), "image/png", 600, 300)]
    )
    assert issues == []
    pix = pymupdf.open(stream=out)[0].get_pixmap(dpi=144)

    def red(p: tuple[int, ...]) -> bool:
        return p[0] > 180 and p[1] < 90 and p[2] < 90

    # Corners of the drawing land on the corners of the area: it fills it, not letterboxed.
    for x, y in (
        (AREA.x0 + 3, AREA.y0 + 3),
        (AREA.x1 - 3, AREA.y0 + 3),
        (AREA.x0 + 3, AREA.y1 - 3),
        (AREA.x1 - 3, AREA.y1 - 3),
    ):
        assert red(_pixel(pix, x, y)), (x, y)
    assert red(_pixel(pix, AREA.x0 + 150, AREA.y0 + 75))
    # The printed line and ticks under the transparent part still show.
    assert max(_pixel(pix, AREA.x0 + 60, 125)) < 80
    assert max(_pixel(pix, AREA.x0 + 90, AREA.y1 - 6)) < 80
    # Transparent areas stay paper white, not filled.
    assert min(_pixel(pix, AREA.x0 + 75, AREA.y0 + 50)) > 230


def test_word_drawing_is_embedded_unchanged() -> None:
    doc = Document()
    doc.add_paragraph("Sketch the apparatus.")
    doc.add_paragraph("")
    buf = io.BytesIO()
    doc.save(buf)
    png = _strokes_png()
    out, issues = render_docx(
        buf.getvalue(),
        [ImageWrite("s1_sketch", DocxParagraphAnchor(block="1"), png, "image/png", 600, 300)],
    )
    assert issues == []
    images = [
        r.target_part.blob
        for r in Document(io.BytesIO(out)).part.rels.values()
        if "image" in r.reltype
    ]
    assert images == [png]
