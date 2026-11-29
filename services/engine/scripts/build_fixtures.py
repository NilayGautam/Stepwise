"""Build the synthetic part of the golden corpus in fixtures/manuals.

Each manual is written programmatically so its expected candidates are known exactly.
Real, permission-cleared manuals are added to the corpus by hand alongside these.

Run: uv run python scripts/build_fixtures.py
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, cast

import docx
import pymupdf
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import parse_xml
from docx.shared import Pt

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "fixtures" / "manuals"

W14 = (
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
    'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"'
)


def _checkbox_sdt() -> str:
    return (
        f'<w:sdt {W14}><w:sdtPr><w14:checkbox><w14:checked w14:val="0"/>'
        '<w14:checkedState w14:val="2612" w14:font="MS Gothic"/>'
        '<w14:uncheckedState w14:val="2610" w14:font="MS Gothic"/></w14:checkbox></w:sdtPr>'
        '<w:sdtContent><w:r><w:rPr><w:rFonts w:ascii="MS Gothic" w:hAnsi="MS Gothic"/></w:rPr>'
        "<w:t>☐</w:t></w:r></w:sdtContent></w:sdt>"
    )


def _text_sdt(placeholder: str) -> str:
    return (
        f"<w:sdt {W14}><w:sdtPr><w:showingPlcHdr/><w:text/></w:sdtPr><w:sdtContent>"
        '<w:r><w:rPr><w:color w:val="808080"/></w:rPr>'
        f"<w:t>{placeholder}</w:t></w:r></w:sdtContent></w:sdt>"
    )


def build_titration_docx(path: Path) -> dict[str, object]:
    d = docx.Document()
    style = d.styles["Normal"]
    style.font.name = "Calibri"  # type: ignore[union-attr]
    style.font.size = Pt(11)  # type: ignore[union-attr]
    d.core_properties.author = "Dept. of Chemistry"
    d.core_properties.title = "Lab 4: Acid-Base Titration"

    h = d.add_heading("Lab 4: Acid-Base Titration", level=1)
    h.alignment = WD_ALIGN_PARAGRAPH.CENTER
    d.add_paragraph("Name: ______________________   Section: ________   Date: ____________")

    d.add_heading("Introduction", level=2)
    d.add_paragraph(
        "In this experiment you will determine the concentration of an unknown sodium "
        "hydroxide (NaOH) solution by titrating it against a standard solution of potassium "
        "hydrogen phthalate (KHP). Titration is a quantitative technique in which a solution of "
        "known concentration is added to a solution of unknown concentration until the reaction "
        "between them is complete, as signalled by an indicator. The equivalence point is reached "
        "when the moles of acid equal the moles of base. Phenolphthalein is colorless in acidic "
        "solution and turns faint pink at a pH of about 8.2."
    )
    d.add_heading("Safety", level=2)
    d.add_paragraph(
        "Wear safety goggles at all times. Sodium hydroxide is corrosive; rinse any skin contact "
        "with water for 15 minutes and notify your TA."
    )

    d.add_heading("Pre-Lab Questions", level=2)
    d.add_paragraph("1. What is the molar mass of KHP (KHC8H4O4)? ____________ g/mol")
    d.add_paragraph("2. Explain why the indicator is added to the flask and not the burette.")
    d.add_paragraph("_" * 70)
    d.add_paragraph("_" * 70)
    d.add_paragraph("_" * 70)
    p = d.add_paragraph("3. I have read the safety section and understand the hazards. ")
    cast("Any", p)._p.append(parse_xml(_checkbox_sdt()))

    d.add_heading("Procedure", level=2)
    d.add_paragraph(
        "Materials: 50 mL burette, 250 mL Erlenmeyer flask, 150 mL beaker, KHP, "
        "phenolphthalein indicator, distilled water"
    )
    d.add_paragraph("Obtain about 100 mL of the unknown NaOH solution in a clean, dry beaker.")
    d.add_paragraph(
        "Rinse the burette twice with 5 mL portions of the NaOH solution, then fill it. "
        "Record the initial burette reading in the data table."
    )
    d.add_paragraph(
        "Weigh approximately 0.5 g of KHP into a 250 mL Erlenmeyer flask. Record the exact mass."
    )
    d.add_paragraph("Dissolve the KHP in 50 mL of distilled water and add 3 drops of indicator.")
    d.add_paragraph(
        "Let the flask stand for 5 minutes so the KHP dissolves completely before titrating."
    )
    d.add_paragraph(
        "Titrate until a faint pink color persists for 30 seconds. Record the final reading."
    )
    d.add_paragraph("Repeat for a total of three trials.")

    d.add_heading("Data", level=2)
    table = d.add_table(rows=4, cols=5)
    table.style = "Table Grid"
    headers = [
        "Trial",
        "Mass KHP (g)",
        "Initial reading (mL)",
        "Final reading (mL)",
        "Volume NaOH (mL)",
    ]
    for i, text in enumerate(headers):
        cell = table.rows[0].cells[i]
        cell.text = text
        for run in cell.paragraphs[0].runs:
            run.bold = True
    for r in range(1, 4):
        table.rows[r].cells[0].text = str(r)

    p = d.add_paragraph("Indicator color at endpoint: ")
    cast("Any", p)._p.append(parse_xml(_text_sdt("Click or tap here to enter text.")))
    d.add_paragraph("Endpoint overshot in any trial?  ☐ Yes   ☐ No")

    d.add_heading("Analysis", level=2)
    d.add_paragraph("4. Calculate the molarity of NaOH for each trial and the average molarity.")
    d.add_paragraph("Average molarity of NaOH: ____________ M")
    d.add_paragraph("5. Why might the three trials give slightly different results?")
    d.add_paragraph("")
    d.add_paragraph("")
    d.add_paragraph("Instructor use only. Do not write below this line.")

    d.save(str(path))
    return {
        "file": path.name,
        "expected": {
            "blank": 5,
            "lines": 1,
            "checkbox": 3,
            "content_control": 1,
            "empty_cell": 12,
            "empty_paragraph": 1,
        },
    }


def build_pendulum_pdf(path: Path) -> dict[str, object]:
    """A flat (non-fillable) PDF with answer lines, a table, a box, and checkboxes."""
    doc = pymupdf.open()
    page = doc.new_page(width=612, height=792)
    y = 72.0

    def text(s: str, size: float = 11, font: str = "tiro", x: float = 72) -> None:
        nonlocal y
        page.insert_text((x, y), s, fontsize=size, fontname=font)
        y += size * 1.6

    text("Physics 101 - Lab 2: The Simple Pendulum", 16, "tibo")
    text("Name: ________________________     Lab partner: ________________________")
    y += 6
    text("Objective", 13, "tibo")
    text("Measure how the period of a pendulum depends on its length and estimate g.")
    text("Procedure", 13, "tibo")
    text("1. Attach the bob and set the string length to 0.50 m. Measure it carefully.")
    text("2. Displace the bob by about 10 degrees and release it. Do not push it.")
    text("3. Time 10 full oscillations with the stopwatch. Repeat for each length below.")
    y += 4
    text("Data", 13, "tibo")

    # Table: 4 rows x 3 cols with grid lines.
    x0, col_w, row_h = 72.0, 150.0, 22.0
    top = y - 8
    headers = ["Length L (m)", "Time for 10 swings (s)", "Period T (s)"]
    lengths = ["0.50", "0.75", "1.00"]
    for r in range(5):
        page.draw_line((x0, top + r * row_h), (x0 + 3 * col_w, top + r * row_h), width=0.8)
    for c in range(4):
        page.draw_line((x0 + c * col_w, top), (x0 + c * col_w, top + 4 * row_h), width=0.8)
    for c, h in enumerate(headers):
        page.insert_text((x0 + c * col_w + 6, top + 15), h, fontsize=10, fontname="tibo")
    for r, length in enumerate(lengths, start=1):
        page.insert_text((x0 + 6, top + r * row_h + 15), length, fontsize=10, fontname="tiro")
    y = top + 4 * row_h + 28

    text("4. Was the amplitude kept below 15 degrees for every trial?")
    for i, label in enumerate(["Yes", "No"]):
        bx = 90 + i * 80
        page.draw_rect(pymupdf.Rect(bx, y - 10, bx + 10, y), width=0.8)
        page.insert_text((bx + 14, y - 1), label, fontsize=11, fontname="tiro")
    y += 24
    text("5. Sketch a graph of T squared versus L in the box below.")
    page.draw_rect(pymupdf.Rect(72, y - 6, 540, y + 194), width=0.8)
    y += 214
    text("6. Use the slope of your graph to calculate g. Show your work.")
    for _ in range(3):
        y += 8
        page.draw_line((72, y), (540, y), width=0.6)
        y += 14
    doc.set_metadata({"title": "Lab 2: The Simple Pendulum", "author": "Physics Department"})
    doc.save(path)
    return {
        "file": path.name,
        "expected": {
            "blank": 2,
            "empty_cell": 6,
            "checkbox": 2,
            "box": 1,
            "lines": 1,
        },
    }


def build_enzyme_fillable_pdf(path: Path) -> dict[str, object]:
    """A fillable PDF (AcroForm) for an enzyme kinetics lab."""
    doc = pymupdf.open()
    page = doc.new_page(width=612, height=792)
    page.insert_text((72, 72), "Biology 210 - Lab 6: Enzyme Activity", fontsize=16, fontname="hebo")
    lines = [
        (110, "Name:"),
        (140, "Temperature of water bath (C):"),
        (170, "Time to color change at pH 5 (s):"),
        (200, "Time to color change at pH 7 (s):"),
        (230, "Time to color change at pH 9 (s):"),
        (260, "Optimal pH observed:"),
    ]
    names = ["name", "temp", "t_ph5", "t_ph7", "t_ph9", "optimal_ph"]
    for (yy, label), name in zip(lines, names, strict=True):
        page.insert_text((72, yy), label, fontsize=11, fontname="helv")
        widget: Any = pymupdf.Widget()
        widget.field_name = name
        widget.field_type = pymupdf.PDF_WIDGET_TYPE_TEXT
        widget.rect = pymupdf.Rect(300, yy - 13, 520, yy + 3)
        widget.text_fontsize = 11
        page.add_widget(widget)
    page.insert_text(
        (72, 300), "Did the negative control change color?", fontsize=11, fontname="helv"
    )
    cb: Any = pymupdf.Widget()
    cb.field_name = "control_changed"
    cb.field_type = pymupdf.PDF_WIDGET_TYPE_CHECKBOX
    cb.rect = pymupdf.Rect(300, 288, 312, 300)
    page.add_widget(cb)
    page.insert_text(
        (72, 340), "Explain how pH affects enzyme activity:", fontsize=11, fontname="helv"
    )
    expl: Any = pymupdf.Widget()
    expl.field_name = "explanation"
    expl.field_type = pymupdf.PDF_WIDGET_TYPE_TEXT
    expl.field_flags = pymupdf.PDF_TX_FIELD_IS_MULTILINE
    expl.rect = pymupdf.Rect(72, 350, 540, 450)
    expl.text_fontsize = 11
    page.add_widget(expl)
    doc.save(path)
    return {"file": path.name, "expected": {"form_field": 8}}


def build_flame_pdf(path: Path) -> dict[str, object]:
    """A flame-test manual with two outlined frames: a sketch area and a figure's frame.

    Ingest can't tell them apart, so both are unsure and the student is asked "What is this?"
    (spec/Tech.md). Used by the end-to-end tests.
    """
    doc = pymupdf.open()
    page = doc.new_page(width=612, height=792)

    def text(y: float, s: str, size: float = 11, font: str = "tiro", x: float = 72) -> None:
        page.insert_text((x, y), s, fontsize=size, fontname=font)

    text(80, "Lab 3: Flame Tests and Emission Spectra", 16, "tibo")
    text(110, "Name: ______________________        Date: ______________")
    text(145, "Procedure", 13, "tibo")
    text(
        168, "Dip a clean wire loop in the sodium chloride solution and hold it in the hottest part"
    )
    text(182, "of the burner flame. Look at the flame through the hand spectroscope.")
    text(210, "1. Sketch the emission spectrum you observe for sodium.")
    page.draw_rect(pymupdf.Rect(72, 222, 540, 330), color=(0, 0, 0), width=1, radius=0.06)
    # A figure's frame, with a printed line drawing inside and its caption under it.
    page.draw_rect(pymupdf.Rect(150, 350, 460, 470), color=(0, 0, 0), width=0.8, radius=0.1)
    page.draw_line((190, 440), (420, 380), color=(0, 0, 0), width=0.6)
    text(486, "Figure 1. A hand spectroscope (not to scale).", 9, x=200)
    text(520, "2. Record the room temperature: __________ C")
    text(552, "3. Which metal gave the brightest flame?")
    for i in range(3):
        page.draw_line((72, 580 + i * 22), (540, 580 + i * 22), color=(0, 0, 0), width=0.6)
    doc.save(path, garbage=4, deflate=True)
    return {"file": path.name, "expected": {"blank": 3, "box": 2, "lines": 1}}


def build_scanned_pdf(source: Path, path: Path, expected: dict[str, int]) -> dict[str, object]:
    """A scan of a printed manual: each page is only a grayscale image, with no text layer."""
    src = pymupdf.open(source)
    doc = pymupdf.open()
    for page in src:
        pix = page.get_pixmap(dpi=200, colorspace=pymupdf.csGRAY)
        out = doc.new_page(width=page.rect.width, height=page.rect.height)
        out.insert_image(out.rect, stream=pix.tobytes("png"))
    doc.save(path, garbage=4, deflate=True)
    return {"file": path.name, "expected": expected}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = [
        build_titration_docx(OUT / "chem-titration.docx"),
        build_pendulum_pdf(OUT / "physics-pendulum.pdf"),
        build_enzyme_fillable_pdf(OUT / "bio-enzyme-fillable.pdf"),
        build_flame_pdf(OUT / "chem-flame-tests.pdf"),
    ]
    pendulum = next(m for m in manifest if m["file"] == "physics-pendulum.pdf")
    manifest.append(
        build_scanned_pdf(
            OUT / "physics-pendulum.pdf",
            OUT / "physics-pendulum-scanned.pdf",
            dict(pendulum["expected"]),  # type: ignore[arg-type]
        )
    )
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"wrote {len(manifest)} manuals to {OUT}")


if __name__ == "__main__":
    main()
