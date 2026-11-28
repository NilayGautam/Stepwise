"""The render operation behind Finish: plan, write, verify, convert, store."""

from __future__ import annotations

from stepwise_engine.convert import ConversionError, docx_to_pdf
from stepwise_engine.docx.render import render_docx
from stepwise_engine.pdf.render import render_pdf
from stepwise_engine.render.plan import plan_writes
from stepwise_engine.schema import (
    ImageValue,
    RenderRequest,
    RenderResponse,
    VerificationIssue,
)
from stepwise_engine.settings import Settings
from stepwise_engine.storage import BlobNotFoundError, BlobStore

CONTENT_TYPES = {
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "pdf": "application/pdf",
}


def render(request: RenderRequest, store: BlobStore, settings: Settings) -> RenderResponse:
    source_format = request.template.document.format
    if request.output_format == "docx" and source_format != "docx":
        return RenderResponse(
            ok=False,
            output_blob=None,
            size_bytes=None,
            issues=[
                VerificationIssue(field_id="", message="A PDF manual can only be saved as PDF.")
            ],
        )
    try:
        original = store.read(request.document_blob)
    except BlobNotFoundError:
        return RenderResponse(
            ok=False,
            output_blob=None,
            size_bytes=None,
            issues=[VerificationIssue(field_id="", message="The original manual is missing.")],
        )

    def load_image(value: ImageValue) -> bytes:
        try:
            return store.read(value.blob)
        except BlobNotFoundError as exc:
            msg = "The uploaded image is missing. Upload it again."
            raise ValueError(msg) from exc

    writes, issues = plan_writes(request.template, request.values, load_image)
    if source_format == "docx":
        data, render_issues = render_docx(original, writes)
    else:
        data, render_issues = render_pdf(original, writes)
    issues.extend(render_issues)
    if issues:
        # Never offer a download that failed verification (spec/Tech.md, Pipeline step 10).
        return RenderResponse(ok=False, output_blob=None, size_bytes=None, issues=issues)

    if request.output_format == "pdf" and source_format == "docx":
        try:
            data = docx_to_pdf(data, settings)
        except ConversionError as exc:
            return RenderResponse(
                ok=False,
                output_blob=None,
                size_bytes=None,
                issues=[VerificationIssue(field_id="", message=str(exc))],
            )

    store.write(request.output_blob, data, CONTENT_TYPES[request.output_format])
    return RenderResponse(ok=True, output_blob=request.output_blob, size_bytes=len(data), issues=[])
