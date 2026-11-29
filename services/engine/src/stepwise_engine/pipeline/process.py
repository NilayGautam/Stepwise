"""Processing a manual end to end: ingest, outline, sections (published progressively), complete.

Progressive-processing rules (spec/Tech.md, Progressive processing):
- Sections are produced and published in document order.
- A published section is checkpointed and never regenerated: a retry reloads it and continues
  from the first unpublished section, so the student's values are never orphaned.
"""

from __future__ import annotations

import hashlib
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass

from stepwise_engine.docx.ingest import ingest_docx
from stepwise_engine.events import EventSink
from stepwise_engine.keys import KeyDecryptionError
from stepwise_engine.llm.gateway import (
    DocumentPayload,
    ModelGateway,
    ModelRequest,
    ProviderError,
    ProviderKeyError,
    ProviderOutputError,
)
from stepwise_engine.pdf.ingest import ingest_pdf
from stepwise_engine.pipeline import prompts
from stepwise_engine.pipeline.build import (
    Published,
    build_outline,
    build_section,
    describe_published,
    fallback_section,
    section_candidates,
    with_passages,
)
from stepwise_engine.pipeline.figures import (
    FoundFigure,
    find_figures,
    in_span,
    pick_figures,
    with_figures,
)
from stepwise_engine.pipeline.llm_models import LlmOutline, LlmSection
from stepwise_engine.pipeline.spots import with_spots
from stepwise_engine.pipeline.view import candidate_line, document_view
from stepwise_engine.schema import (
    CompletedEvent,
    Credentials,
    DocumentInfo,
    FailedEvent,
    FailureCause,
    IngestJob,
    IngestResult,
    LabTemplate,
    Outline,
    OutlineReadyEvent,
    OutlineSection,
    Section,
    SectionPublishedEvent,
    Usage,
)
from stepwise_engine.settings import Settings
from stepwise_engine.storage import BlobNotFoundError, BlobStore

log = logging.getLogger(__name__)

HOSTED_UNAVAILABLE = (
    "Stepwise's free processing isn't working right now. Try again in a little while."
)


class DocumentError(Exception):
    """The document itself cannot be processed; retrying will not help."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass
class Deps:
    store: BlobStore
    events: EventSink
    gateway_for: Callable[[Credentials], ModelGateway]
    settings: Settings


def work_prefix(template_id: str) -> str:
    return f"work/{template_id}/"


def run_ingest_job(job: IngestJob, deps: Deps) -> None:
    """Process one job. Emits ``completed`` or ``failed``.

    Unexpected exceptions propagate so the queue redelivers the job; checkpoints make redelivery
    cheap. Expected failures are reported to the web app and do not propagate.
    """
    usage: list[Usage] = []

    def fail(cause: FailureCause, code: str, message: str, *, retryable: bool) -> None:
        deps.events.send(
            FailedEvent(
                template_id=job.template_id,
                cause=cause,
                code=code,
                message=message,
                retryable=retryable,
                usage=usage,
            )
        )

    try:
        template = process(job, deps, usage)
    except DocumentError as exc:
        fail(FailureCause.DOCUMENT, exc.code, str(exc), retryable=False)
        return
    except KeyDecryptionError as exc:
        fail(FailureCause.PROVIDER_KEY, "key_decryption", str(exc), retryable=True)
        return
    except ProviderKeyError as exc:
        if job.credentials.mode == "hosted":
            # Stepwise's own key failed (expired, revoked, out of credit): an operator problem,
            # never the student's, and retryable once the hosted key is replaced.
            log.error("hosted API key failed for %s: %s", job.template_id, exc)
            fail(
                FailureCause.PROVIDER,
                "hosted_unavailable",
                HOSTED_UNAVAILABLE,
                retryable=True,
            )
            return
        # Retryable once the student fixes their key.
        fail(FailureCause.PROVIDER_KEY, exc.code, str(exc), retryable=True)
        return
    except ProviderError as exc:
        log.warning("provider error for %s: %s (request %s)", job.template_id, exc, exc.request_id)
        fail(FailureCause.PROVIDER, exc.code, str(exc), retryable=exc.retryable)
        return
    deps.events.send(CompletedEvent(template_id=job.template_id, template=template, usage=usage))


def _load_ingest(job: IngestJob, data: bytes) -> IngestResult:
    try:
        return ingest_docx(data) if job.format == "docx" else ingest_pdf(data)
    except Exception as exc:
        log.info("ingest failed for %s: %s", job.template_id, exc)
        raise DocumentError(
            "unreadable",
            "Stepwise couldn't read this file. "
            "Check that it opens correctly, then upload it again.",
        ) from exc


def process(job: IngestJob, deps: Deps, usage: list[Usage]) -> LabTemplate:
    store, settings = deps.store, deps.settings
    work = work_prefix(job.template_id)

    try:
        data = store.read(job.document_blob)
    except BlobNotFoundError as exc:
        raise DocumentError("missing", "The uploaded file could not be found.") from exc
    if len(data) > settings.max_bytes:
        raise DocumentError("too_large", "This file is larger than the 25 MB limit.")
    if hashlib.sha256(data).hexdigest() != job.sha256:
        raise DocumentError("hash_mismatch", "The uploaded file changed during processing.")

    ingest_path = work + "ingest.json"
    if store.exists(ingest_path):
        ingest = IngestResult.model_validate_json(store.read(ingest_path))
    else:
        ingest = _load_ingest(job, data)
        if ingest.page_count and ingest.page_count > settings.max_pages:
            raise DocumentError(
                "too_many_pages", f"This manual has more than {settings.max_pages} pages."
            )
        if not any(b.text.strip() for b in ingest.blocks):
            raise DocumentError(
                "no_text",
                "No text could be read in this file, even from the page images. If it's a scan, "
                "try a clearer, upright scan of at least 200 dpi.",
            )
        store.write(ingest_path, ingest.model_dump_json().encode(), "application/json")

    payload = DocumentPayload(view=document_view(ingest), pdf=data if job.format == "pdf" else None)
    gateway = deps.gateway_for(job.credentials)

    outline = _outline(job, deps, ingest, payload, gateway, usage)
    deps.events.send(
        OutlineReadyEvent(
            template_id=job.template_id,
            title=outline.title,
            section_titles=[s.title for s in outline.sections],
            page_count=ingest.page_count,
        )
    )

    published = Published()
    total = len(outline.sections)
    figures: list[FoundFigure] | None = None  # found once, on the first section that needs them
    for i, osec in enumerate(outline.sections):
        path = f"{work}sections/{i}.json"
        if store.exists(path):
            section = Section.model_validate_json(store.read(path))
        else:
            if figures is None:
                figures = find_figures(ingest, data)
            here = in_span(figures, ingest, (osec.start_block, osec.end_block))
            section = _section(
                i, total, osec, outline, ingest, payload, gateway, published, deps, usage
            )
            section = with_spots(
                section, ingest, data if job.format == "pdf" else None, store, work
            )
            section = pick_figures(section, here, ingest, gateway, usage, outline.title)
            section = with_figures(section, ingest, here, data, store, work)
            store.write(path, section.model_dump_json().encode(), "application/json")
        section = with_passages(section, ingest)
        published.sections.append(section)
        deps.events.send(
            SectionPublishedEvent(
                template_id=job.template_id, section=section, total_sections=total
            )
        )

    template = LabTemplate(
        document=DocumentInfo(format=job.format, sha256=job.sha256, page_count=ingest.page_count),
        title=outline.title,
        outline=outline,
        sections=published.sections,
    )
    store.write(work + "template.json", template.model_dump_json().encode(), "application/json")
    return template


def _outline(
    job: IngestJob,
    deps: Deps,
    ingest: IngestResult,
    payload: DocumentPayload,
    gateway: ModelGateway,
    usage: list[Usage],
) -> Outline:
    path = work_prefix(job.template_id) + "outline.json"
    if deps.store.exists(path):
        return Outline.model_validate_json(deps.store.read(path))
    task = prompts.OUTLINE_TASK.format(
        first_block=ingest.blocks[0].id, last_block=ingest.blocks[-1].id
    )
    errors: list[str] = []
    for attempt in range(1 + deps.settings.max_repairs):
        text = (
            task
            if attempt == 0
            else task
            + "\n\nProblems with your previous outline:\n"
            + ("\n".join(f"- {e}" for e in errors))
        )
        result = gateway.generate(
            ModelRequest(
                system=prompts.SYSTEM,
                document=payload,
                task=text,
                output_type=LlmOutline,
                effort="medium",
                purpose="outline",
                max_tokens=32000,
            )
        )
        usage.append(result.usage)
        outline, errors = build_outline(result.output, ingest)
        if outline.sections:
            deps.store.write(path, outline.model_dump_json().encode(), "application/json")
            return outline
    msg = "The model could not outline this manual."
    raise ProviderOutputError(msg)


def _section(
    index: int,
    total: int,
    osec: OutlineSection,
    outline: Outline,
    ingest: IngestResult,
    payload: DocumentPayload,
    gateway: ModelGateway,
    published: Published,
    deps: Deps,
    usage: list[Usage],
) -> Section:
    cands = section_candidates(ingest, osec)
    task = prompts.SECTION_TASK.format(
        number=index + 1,
        total=total,
        title=osec.title,
        phase=osec.phase.value,
        start_block=osec.start_block,
        end_block=osec.end_block,
        context=outline.context or "(none)",
        candidates="\n".join(candidate_line(c) for c in cands) or "(none)",
        published=describe_published(published),
    )
    raw: LlmSection | None = None
    errors: list[str] = []
    for attempt in range(1 + deps.settings.max_repairs):
        text = task
        if attempt > 0 and raw is not None:
            text = (
                task
                + "\n\nYour previous answer:\n"
                + json.dumps(raw.model_dump(), ensure_ascii=False)
                + "\n\n"
                + prompts.REPAIR_TASK.format(errors="\n".join(f"- {e}" for e in errors))
            )
        result = gateway.generate(
            ModelRequest(
                system=prompts.SYSTEM,
                document=payload,
                task=text,
                output_type=LlmSection,
                effort="high",
            )
        )
        usage.append(result.usage)
        raw = result.output
        section, errors = build_section(
            raw, index=index, ingest=ingest, outline_section=osec, published=published
        )
        if not errors:
            return section
        log.info("section %s attempt %s had %s problems", index + 1, attempt + 1, len(errors))
    log.warning("section %s fell back after repairs: %s", index + 1, errors)
    return fallback_section(
        raw, index=index, ingest=ingest, outline_section=osec, published=published
    )
