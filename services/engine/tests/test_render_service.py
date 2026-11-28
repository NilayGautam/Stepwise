"""The render service behind Finish: verified output, PDF copies, and refusal to ship bad files."""

from __future__ import annotations

import hashlib
from pathlib import Path

import pymupdf
import pytest

from stepwise_engine.events import MemorySink
from stepwise_engine.llm.dev_fake import DevFakeGateway
from stepwise_engine.pipeline.process import Deps, run_ingest_job
from stepwise_engine.render.service import render
from stepwise_engine.schema import (
    CompletedEvent,
    FieldType,
    FieldValue,
    HostedCredentials,
    IngestJob,
    LabTemplate,
    RenderRequest,
)
from stepwise_engine.settings import Settings
from stepwise_engine.storage import LocalBlobStore

from .conftest import soffice_available


def _template(store: LocalBlobStore, manuals: Path, name: str) -> LabTemplate:
    data = (manuals / name).read_bytes()
    store.write(f"documents/{name}", data, "x")
    sink = MemorySink()
    job = IngestJob(
        job_id="j",
        template_id=f"tpl-{name}",
        document_blob=f"documents/{name}",
        format="docx" if name.endswith(".docx") else "pdf",
        sha256=hashlib.sha256(data).hexdigest(),
        credentials=HostedCredentials(),
    )
    settings = Settings(shared_secret="s" * 40)
    run_ingest_job(job, Deps(store, sink, lambda _c: DevFakeGateway(), settings))
    event = sink.events[-1]
    assert isinstance(event, CompletedEvent)
    return event.template


def _first_text_field(template: LabTemplate) -> str:
    return next(f.id for s in template.sections for f in s.fields if f.type == FieldType.TEXT)


@pytest.mark.libreoffice
@pytest.mark.skipif(not soffice_available(), reason="LibreOffice is not installed")
def test_docx_render_with_pdf_copy(tmp_path: Path, manuals: Path) -> None:
    store = LocalBlobStore(tmp_path)
    template = _template(store, manuals, "chem-titration.docx")
    field = _first_text_field(template)
    values: dict[str, FieldValue] = {field: "Jordan Lee"}
    settings = Settings(shared_secret="s" * 40)
    for fmt in ("docx", "pdf"):
        result = render(
            RenderRequest(
                template=template,
                document_blob="documents/chem-titration.docx",
                values=values,
                output_blob=f"renders/out.{fmt}",
                output_format=fmt,
            ),
            store,
            settings,
        )
        assert result.ok, result.issues
        assert (result.size_bytes or 0) > 1000
    pdf = pymupdf.open(stream=store.read("renders/out.pdf"))
    assert "Jordan Lee" in pdf[0].get_text()


def test_invalid_value_blocks_the_download(tmp_path: Path, manuals: Path) -> None:
    store = LocalBlobStore(tmp_path)
    template = _template(store, manuals, "physics-pendulum.pdf")
    table = next(f.id for s in template.sections for f in s.fields if f.type == FieldType.TABLE)
    result = render(
        RenderRequest(
            template=template,
            document_blob="documents/physics-pendulum.pdf",
            values={table: "not a table"},
            output_blob="renders/out.pdf",
            output_format="pdf",
        ),
        store,
        Settings(shared_secret="s" * 40),
    )
    assert not result.ok
    assert result.output_blob is None
    assert not store.exists("renders/out.pdf")


def test_pdf_manual_cannot_become_docx(tmp_path: Path, manuals: Path) -> None:
    store = LocalBlobStore(tmp_path)
    template = _template(store, manuals, "physics-pendulum.pdf")
    result = render(
        RenderRequest(
            template=template,
            document_blob="documents/physics-pendulum.pdf",
            values={},
            output_blob="renders/out.docx",
            output_format="docx",
        ),
        store,
        Settings(shared_secret="s" * 40),
    )
    assert not result.ok
