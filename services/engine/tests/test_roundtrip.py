"""Round-trip fidelity over the golden corpus: ingest, fill every candidate, render, verify.

These enforce spec principles 1 and 2: every value lands at its anchor, nothing else changes,
and nothing Stepwise-specific is added to the file.
"""

from __future__ import annotations

import io
import json
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any, cast

import docx
import pymupdf
import pytest

from stepwise_engine.docx import ooxml
from stepwise_engine.docx.ingest import ingest_docx
from stepwise_engine.docx.render import render_docx
from stepwise_engine.pdf.ingest import ingest_pdf
from stepwise_engine.pdf.render import render_pdf
from stepwise_engine.render.plan import (
    TextWrite,
    _field_writes,  # pyright: ignore[reportPrivateUsage]
)
from stepwise_engine.schema import (
    CandidateKind,
    DocxCellAnchor,
    DocxSpanAnchor,
    FieldKind,
    FieldType,
    TableCellAnchor,
    TableColumn,
    TableRow,
    TableSpec,
    TableValue,
    TemplateField,
)

from .helpers import fill_all, sample_value

MANIFEST: list[dict[str, Any]] = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/manuals/manifest.json").read_text()
)


def _ingest(path: Path):
    data = path.read_bytes()
    return data, ingest_docx(data) if path.suffix == ".docx" else ingest_pdf(data)


@pytest.mark.parametrize("entry", MANIFEST, ids=[m["file"] for m in MANIFEST])
def test_ingest_finds_expected_candidates(manuals: Path, entry: dict[str, Any]) -> None:
    _, result = _ingest(manuals / entry["file"])
    counts = Counter(c.kind.value for c in result.candidates)
    assert dict(counts) == entry["expected"]
    ids = [c.id for c in result.candidates]
    assert len(ids) == len(set(ids)), "candidate ids must be unique"
    block_ids = {b.id for b in result.blocks}
    for c in result.candidates:
        assert c.location in block_ids, f"{c.id} points at missing block {c.location}"


@pytest.mark.parametrize("entry", MANIFEST, ids=[m["file"] for m in MANIFEST])
def test_render_every_candidate_verifies(manuals: Path, entry: dict[str, Any]) -> None:
    path = manuals / entry["file"]
    data, result = _ingest(path)
    writes = fill_all(result)
    if path.suffix == ".docx":
        out, issues = render_docx(data, writes)
    else:
        out, issues = render_pdf(data, writes)
    assert issues == []
    assert out != data


def test_docx_preserves_everything_else(manuals: Path) -> None:
    data, result = _ingest(manuals / "chem-titration.docx")
    out, issues = render_docx(data, fill_all(result))
    assert issues == []

    before = docx.Document(io.BytesIO(data))
    after = docx.Document(io.BytesIO(out))
    assert after.core_properties.author == before.core_properties.author
    assert after.core_properties.title == before.core_properties.title
    assert after.core_properties.revision == (before.core_properties.revision or 0) + 1

    # Every non-candidate paragraph keeps its exact text.
    filled = {c.location for c in result.candidates}
    before_text = {b.id: b.text for b in result.blocks if b.id not in filled}
    after_blocks = {b.id: b.text for b in ingest_docx(out).blocks}
    for bid, text in before_text.items():
        if "⟦" not in text and bid in after_blocks:
            assert after_blocks[bid] == text

    # No new parts (no comments, custom properties, or tracking) and no tool fingerprints.
    with zipfile.ZipFile(io.BytesIO(data)) as z1, zipfile.ZipFile(io.BytesIO(out)) as z2:
        new_parts = set(z2.namelist()) - set(z1.namelist())
        assert all(p.startswith("word/media/") for p in new_parts), new_parts
        assert "docProps/custom.xml" not in z2.namelist()
        for name in z2.namelist():
            if name.endswith(".xml"):
                xml = z2.read(name).decode("utf-8", "ignore").lower()
                assert "stepwise" not in xml, name
                assert "<w:ins " not in xml, name
                assert "<w:del " not in xml, name


def test_docx_answers_match_surrounding_typography(manuals: Path) -> None:
    data, result = _ingest(manuals / "chem-titration.docx")
    out, _ = render_docx(data, fill_all(result))
    body = ooxml.document_body(docx.Document(io.BytesIO(out)))
    # The content control showed a grey placeholder; the answer must not inherit grey.
    for sdt in body.iter(ooxml.SDT):
        for run in sdt.iter(ooxml.R):
            color = run.find(f"{ooxml.RPR}/{ooxml.w('color')}")
            assert color is None or color.get(ooxml.w("val")) != "808080"


def test_docx_two_blanks_in_one_paragraph(manuals: Path) -> None:
    data, result = _ingest(manuals / "chem-titration.docx")
    header = [c for c in result.candidates if c.location == "p2"]
    assert len(header) == 3
    assert all(isinstance(c.anchor, DocxSpanAnchor) for c in header)
    writes = [
        TextWrite(c.id, c.anchor, v, False)
        for c, v in zip(header, ["Ada", "B3", "Nov 27"], strict=True)
    ]
    out, issues = render_docx(data, writes)
    assert issues == []
    text = next(b.text for b in ingest_docx(out).blocks if b.id == "p2")
    assert text == "Name: Ada   Section: B3   Date: Nov 27"


def test_pdf_preserves_metadata_and_adds_no_producer(manuals: Path) -> None:
    data, result = _ingest(manuals / "physics-pendulum.pdf")
    out, issues = render_pdf(data, fill_all(result))
    assert issues == []
    before = pymupdf.open(stream=data).metadata or {}
    after = pymupdf.open(stream=out).metadata or {}
    for key in ("title", "author", "creator", "producer", "creationDate", "subject", "keywords"):
        assert after.get(key) == before.get(key), key
    assert after.get("modDate")
    assert b"stepwise" not in out.lower()


def test_pdf_form_values_are_form_values(manuals: Path) -> None:
    data, result = _ingest(manuals / "bio-enzyme-fillable.pdf")
    out, issues = render_pdf(data, fill_all(result))
    assert issues == []
    doc = pymupdf.open(stream=out)
    values = {w.field_name: w.field_value for w in doc[0].widgets()}  # type: ignore[union-attr]
    name = next(c for c in result.candidates if c.context.startswith("Name"))
    assert values["name"] == sample_value(name)
    assert values["control_changed"] not in (None, False, "Off", "")


def test_pdf_too_long_answer_is_reported_not_squeezed(manuals: Path) -> None:
    data, result = _ingest(manuals / "physics-pendulum.pdf")
    blank = next(c for c in result.candidates if c.kind == CandidateKind.BLANK)
    _, issues = render_pdf(data, [TextWrite(blank.id, blank.anchor, "word " * 80, False)])
    assert len(issues) == 1
    assert "too long" in issues[0].message


def test_docx_table_grows_for_extra_trials(manuals: Path) -> None:
    """More trials than the manual's table has rows: copies of the last row, labeled on."""
    data, result = _ingest(manuals / "chem-titration.docx")
    cells = [c for c in result.candidates if isinstance(c.anchor, DocxCellAnchor)]
    assert cells
    anchors = [cast(DocxCellAnchor, c.anchor) for c in cells]
    table_path = anchors[0].table
    field = TemplateField(
        id="data",
        section_id="s1",
        label="Data table",
        type=FieldType.TABLE,
        kind=FieldKind.MEASUREMENT,
        table=TableSpec(
            columns=[TableColumn(key=f"c{a.col}", label=f"Col {a.col}") for a in anchors],
            rows=[TableRow(key=f"r{a.row}", label=f"Row {a.row}") for a in anchors],
            cells=[TableCellAnchor(row=f"r{a.row}", col=f"c{a.col}", anchor=a) for a in anchors],
        ),
    )
    first_col = min(a.col for a in anchors)
    last_row = max(a.row for a in anchors)
    value = TableValue(
        cells={
            f"r{last_row}": {f"c{first_col}": "0.5087"},
            "extra_1": {f"c{first_col}": "0.5120"},
            "extra_2": {f"c{first_col}": "0.4998"},
        }
    )
    writes = _field_writes(field, value, lambda _v: b"")
    out, issues = render_docx(data, writes)
    assert issues == []

    tbl = ooxml.resolve_path(ooxml.document_body(docx.Document(io.BytesIO(out))), table_path)
    rows = ooxml.table_rows(tbl)
    original_rows = len(
        ooxml.table_rows(
            ooxml.resolve_path(ooxml.document_body(docx.Document(io.BytesIO(data))), table_path)
        )
    )
    assert len(rows) == original_rows + 2

    def cell(row: int, col: int) -> str:
        return " ".join(
            ooxml.paragraph_text(p) for p in ooxml.cell_paragraphs(ooxml.cell_at(tbl, row, col))
        ).strip()

    assert cell(last_row + 1, first_col) == "0.5120"
    assert cell(last_row + 2, first_col) == "0.4998"
    # The printed label column continues the numbering ("Trial 3" -> "Trial 4", "Trial 5").
    base_label = cell(last_row, 0)
    if base_label and first_col != 0:
        prefix = base_label.rstrip("0123456789")
        number = int(base_label[len(prefix) :])
        assert cell(last_row + 1, 0) == f"{prefix}{number + 1}"
        assert cell(last_row + 2, 0) == f"{prefix}{number + 2}"


def test_pdf_tables_cannot_grow(manuals: Path) -> None:
    _, result = _ingest(manuals / "physics-pendulum.pdf")
    cell = next(c for c in result.candidates if c.table)
    field = TemplateField(
        id="data",
        section_id="s1",
        label="Data table",
        type=FieldType.TABLE,
        kind=FieldKind.MEASUREMENT,
        table=TableSpec(
            columns=[TableColumn(key="c", label="C")],
            rows=[TableRow(key="r", label="R")],
            cells=[TableCellAnchor(row="r", col="c", anchor=cell.anchor)],
        ),
    )
    with pytest.raises(ValueError, match="Word table"):
        _field_writes(field, TableValue(cells={"extra_1": {"c": "1"}}), lambda _v: b"")
