"""Drawing areas in Word manuals (spec/Tech.md, Drawing pad and drawing areas).

Ingest offers empty text boxes, empty drawing canvases, closed boxes drawn with paragraph
borders, and the empty space after a prompt to draw as answer spaces that can take a picture.
Render puts the picture (or text) inside them, and verification confirms it landed.
"""

from __future__ import annotations

import io
import zipfile
from typing import Any, cast

import docx
from docx.shared import Pt
from lxml import etree

from stepwise_engine.docx import ooxml
from stepwise_engine.docx.ingest import ingest_docx
from stepwise_engine.docx.render import render_docx
from stepwise_engine.render.plan import ImageWrite, TextWrite
from stepwise_engine.schema import (
    Candidate,
    CandidateKind,
    DocxAreaAnchor,
    DocxCanvasAnchor,
    DocxParagraphAnchor,
    DocxTextBoxAnchor,
)

from .helpers import sample_png

NS = (
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" '
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
    'xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" '
    'xmlns:v="urn:schemas-microsoft-com:vml"'
)
INCH = 914400


def _text_box(text: str = "", *, cx: int = 3 * INCH, cy: int = 2 * INCH, line: bool = True) -> str:
    """A floating text box the way Word saves it: DrawingML first, a VML copy as fallback."""
    run = f"<w:r><w:t>{text}</w:t></w:r>" if text else ""
    ln = "" if line else "<a:ln><a:noFill/></a:ln>"
    return f"""<w:r {NS}><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>
<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1"
 behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>
<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>
<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>
<wp:extent cx="{cx}" cy="{cy}"/><wp:wrapSquare wrapText="bothSides"/>
<wp:docPr id="90" name="Text Box 1"/><wp:cNvGraphicFramePr/>
<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/>
<a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>{ln}
</wps:spPr><wps:txbx><w:txbxContent><w:p>{run}</w:p></w:txbxContent></wps:txbx>
<wps:bodyPr lIns="91440" tIns="45720" rIns="91440" bIns="45720"/></wps:wsp>
</a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>
<mc:Fallback><w:pict>
<v:shape style="position:absolute;width:{cx / 12700:.0f}pt;height:{cy / 12700:.0f}pt">
<v:textbox><w:txbxContent><w:p>{run}</w:p></w:txbxContent></v:textbox></v:shape></w:pict>
</mc:Fallback></mc:AlternateContent></w:r>"""


def _canvas(*, inline: bool = True, shape: bool = False) -> str:
    extent = f'<wp:extent cx="{4 * INCH}" cy="{3 * INCH}"/>'
    graphic = f"""<a:graphic><a:graphicData
 uri="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas"><wpc:wpc>
<wpc:bg/><wpc:whole/>{"<wps:wsp><wps:spPr/><wps:bodyPr/></wps:wsp>" if shape else ""}
</wpc:wpc></a:graphicData></a:graphic>"""
    if inline:
        place = f'<wp:inline>{extent}<wp:docPr id="91" name="Canvas 1"/>{graphic}</wp:inline>'
    else:
        place = f"""<wp:anchor simplePos="0" relativeHeight="2" behindDoc="0" locked="0"
 layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>
<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>
<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>
{extent}<wp:wrapTopAndBottom/><wp:docPr id="92" name="Canvas 2"/>{graphic}</wp:anchor>"""
    return f"""<w:r {NS}><mc:AlternateContent><mc:Choice Requires="wpc"><w:drawing>{place}
</w:drawing></mc:Choice><mc:Fallback><w:pict><v:group style="width:288pt;height:216pt"/>
</w:pict></mc:Fallback></mc:AlternateContent></w:r>"""


def _borders(sides: tuple[str, ...]) -> str:
    inner = "".join(f'<w:{s} w:val="single" w:sz="4" w:space="1" w:color="auto"/>' for s in sides)
    return f"<w:pPr {NS}><w:pBdr>{inner}</w:pBdr></w:pPr>"


def _manual(build: Any) -> bytes:
    document = docx.Document()
    style = cast("Any", document.styles["Normal"])
    style.font.size = Pt(11)
    build(document)
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


def _host(document: Any, xml: str, text: str = "") -> None:
    p = document.add_paragraph(text)
    p._p.append(etree.fromstring(xml))


BOX = ("top", "left", "bottom", "right")


def _bordered(document: Any, count: int, sides: tuple[str, ...] = BOX) -> None:
    for _ in range(count):
        p = document.add_paragraph()
        p._p.insert(0, etree.fromstring(_borders(sides)))


def _by_kind(cands: list[Candidate], kind: CandidateKind) -> list[Candidate]:
    return [c for c in cands if c.kind == kind]


def _render_image(data: bytes, cand: Candidate, width: int = 400, height: int = 250):
    png = sample_png(width, height)
    return render_docx(data, [ImageWrite(cand.id, cand.anchor, png, "image/png", width, height)])


def _body(data: bytes):
    return ooxml.document_body(docx.Document(io.BytesIO(data)))


# ---------------------------------------------------------------------------
# Text boxes
# ---------------------------------------------------------------------------


def _text_box_manual(**box: Any) -> bytes:
    def build(d: Any) -> None:
        d.add_paragraph("Sketch the apparatus in the box.")
        _host(d, _text_box(**box))
        d.add_paragraph("Next part.")

    return _manual(build)


def test_empty_text_box_is_a_picture_space_counted_once() -> None:
    result = ingest_docx(_text_box_manual())
    boxes = _by_kind(result.candidates, CandidateKind.BOX)
    assert len(boxes) == 1, "the VML copy of the box must not count twice"
    box = boxes[0]
    assert isinstance(box.anchor, DocxTextBoxAnchor)
    assert box.capacity == "image"
    assert box.doubt is None
    host = next(b for b in result.blocks if b.id == box.location)
    assert f"⟦{box.id}: empty text box⟧" in host.text


def test_small_or_borderless_text_boxes() -> None:
    small = ingest_docx(_text_box_manual(cx=INCH, cy=int(0.35 * INCH))).candidates
    assert [c.capacity for c in small] == ["short"]
    invisible = ingest_docx(_text_box_manual(line=False)).candidates
    assert invisible[0].doubt is not None
    assert "no border" in invisible[0].doubt


def test_text_box_text_is_read_and_its_blanks_found() -> None:
    def build(d: Any) -> None:
        _host(d, _text_box("Mass of beaker: _____ g"), "Figure 2")

    result = ingest_docx(_manual(build))
    blanks = _by_kind(result.candidates, CandidateKind.BLANK)
    assert len(blanks) == 1
    host = next(b for b in result.blocks if b.id == blanks[0].location)
    assert host.text.count("[text box:") == 1
    assert f"Mass of beaker: ⟦{blanks[0].id}⟧ g" in host.text
    out, issues = render_docx(
        _manual(build), [TextWrite(blanks[0].id, blanks[0].anchor, "12.31", False)]
    )
    assert issues == []
    assert b"12.31" in _document_xml(out)
    assert b"mc:Fallback" not in _document_xml(out), "the stale VML copy is dropped"


def test_picture_fits_inside_the_text_box() -> None:
    data = _text_box_manual()
    box = ingest_docx(data).candidates[0]
    out, issues = _render_image(data, box, 800, 200)
    assert issues == []
    body = _body(out)
    txbx = ooxml.resolve_path(body, cast("DocxTextBoxAnchor", box.anchor).path)
    extent = next(txbx.iter(ooxml.WP_EXTENT))
    cx, cy = int(extent.get("cx", "0")), int(extent.get("cy", "0"))
    inner_w, inner_h = 3 * INCH - 2 * 91440, 2 * INCH - 2 * 45720
    assert cx <= inner_w
    assert cy <= inner_h
    assert abs(cx / cy - 4.0) < 0.01, "keeps the picture's proportions"
    assert cx == inner_w, "uses the box's full width"
    assert b"mc:Fallback" not in _document_xml(out)


def test_text_into_a_text_box() -> None:
    data = _text_box_manual()
    box = ingest_docx(data).candidates[0]
    out, issues = render_docx(data, [TextWrite(box.id, box.anchor, "A ramp and a cart.", True)])
    assert issues == []
    txbx = ooxml.resolve_path(_body(out), cast("DocxTextBoxAnchor", box.anchor).path)
    assert "A ramp and a cart." in "".join(t.text or "" for t in txbx.iter(ooxml.T))


# ---------------------------------------------------------------------------
# Canvases
# ---------------------------------------------------------------------------


def test_empty_canvas_becomes_the_picture() -> None:
    for inline in (True, False):

        def build(d: Any, inline: bool = inline) -> None:
            d.add_paragraph("Draw the free-body diagram.")
            _host(d, _canvas(inline=inline))

        data = _manual(build)
        cands = ingest_docx(data).candidates
        assert len(cands) == 1
        canvas = cands[0]
        assert isinstance(canvas.anchor, DocxCanvasAnchor)
        assert canvas.capacity == "image"
        out, issues = _render_image(data, canvas)
        assert issues == []
        xml = _document_xml(out)
        assert b"wpc:wpc" not in xml
        assert b"<a:blip" in xml
        extent = next(_body(out).iter(ooxml.WP_EXTENT))
        assert int(extent.get("cx", "0")) <= 4 * INCH
        assert int(extent.get("cy", "0")) <= 3 * INCH
        # A floating canvas keeps its place on the page.
        assert (b"<wp:anchor" in xml) == (not inline)


def test_canvas_with_shapes_is_not_a_space() -> None:
    def build(d: Any) -> None:
        _host(d, _canvas(shape=True))

    assert ingest_docx(_manual(build)).candidates == []


def test_text_replaces_an_empty_canvas() -> None:
    def build(d: Any) -> None:
        d.add_paragraph("Draw the setup.")
        _host(d, _canvas())

    data = _manual(build)
    canvas = ingest_docx(data).candidates[0]
    out, issues = render_docx(data, [TextWrite(canvas.id, canvas.anchor, "No sketch.", False)])
    assert issues == []
    assert b"wpc:wpc" not in _document_xml(out)


# ---------------------------------------------------------------------------
# Bordered boxes and drawing areas
# ---------------------------------------------------------------------------


def test_bordered_box_after_a_prompt() -> None:
    def build(d: Any) -> None:
        d.add_paragraph("Draw the spectrum you see in the box below.")
        _bordered(d, 6)
        d.add_paragraph("Questions")

    data = _manual(build)
    cands = ingest_docx(data).candidates
    assert len(cands) == 1
    box = cands[0]
    assert box.kind == CandidateKind.BOX
    assert isinstance(box.anchor, DocxAreaAnchor)
    assert len(box.anchor.blocks) == 6
    assert box.capacity == "image"
    assert box.doubt is None
    assert "Draw the spectrum" in box.context

    out, issues = _render_image(data, box, 400, 100)
    assert issues == []
    paragraphs = list(_body(out).iter(ooxml.P))
    bordered = [p for p in paragraphs if ooxml.paragraph_border_sides(p, {})]
    assert 1 <= len(bordered) < 6, "the picture takes the room of the lines it covers"
    assert any(True for _ in bordered[0].iter(ooxml.A_BLIP))
    assert "bottom" in ooxml.paragraph_border_sides(bordered[-1], {}), "the box stays closed"


def test_lone_bordered_box_is_doubtful_and_open_borders_are_not_boxes() -> None:
    def build(d: Any) -> None:
        d.add_paragraph("Results")
        _bordered(d, 4)
        d.add_paragraph("Notes")
        _bordered(d, 3, ("top", "bottom"))  # rules above and below, not a box

    cands = ingest_docx(_manual(build)).candidates
    assert len(cands) == 1
    assert cands[0].kind == CandidateKind.BOX
    assert cands[0].doubt is not None


def test_border_from_the_paragraph_style() -> None:
    def build(d: Any) -> None:
        styles = d.styles.element
        styles.append(
            etree.fromstring(
                f'<w:style {NS} w:type="paragraph" w:styleId="AnswerBox">'
                '<w:name w:val="Answer Box"/><w:basedOn w:val="Normal"/>'
                f"{_borders(('top', 'left', 'bottom', 'right'))}</w:style>"
            )
        )
        d.add_paragraph("Sketch the graph of position against time.")
        for _ in range(4):
            d.add_paragraph(style="Answer Box")

    cands = ingest_docx(_manual(build)).candidates
    assert [c.kind for c in cands] == [CandidateKind.BOX]
    assert cands[0].capacity == "image"


def test_empty_lines_after_a_drawing_prompt_are_a_drawing_area() -> None:
    def build(d: Any) -> None:
        d.add_paragraph("3. Sketch the velocity of the cart against time.")
        for _ in range(8):
            d.add_paragraph()
        d.add_paragraph("4. Explain what the slope means.")
        for _ in range(3):
            d.add_paragraph()

    data = _manual(build)
    cands = ingest_docx(data).candidates
    assert [c.kind for c in cands] == [CandidateKind.EMPTY_PARAGRAPH] * 2
    area, answer = cands
    assert area.capacity == "image"
    assert isinstance(area.anchor, DocxAreaAnchor)
    assert answer.capacity == "long"
    assert isinstance(answer.anchor, DocxParagraphAnchor)

    before = len(list(_body(data).iter(ooxml.P)))
    out, issues = _render_image(data, area, 400, 250)
    assert issues == []
    after = len(list(_body(out).iter(ooxml.P)))
    assert before - 7 <= after < before, "empty lines under the picture are reused"

    text = TextWrite(area.id, area.anchor, "It rises, then levels.", True)
    out, issues = render_docx(data, [text])
    assert issues == []
    assert len(list(_body(out).iter(ooxml.P))) == before, "text keeps the space as it was"


def test_question_words_alone_do_not_make_a_drawing_area() -> None:
    def build(d: Any) -> None:
        d.add_paragraph("Use the graph above to determine the slope.")
        d.add_paragraph()
        d.add_paragraph()

    cands = ingest_docx(_manual(build)).candidates
    assert [c.capacity for c in cands] == ["long"]


def _document_xml(data: bytes) -> bytes:
    return zipfile.ZipFile(io.BytesIO(data)).read("word/document.xml")
