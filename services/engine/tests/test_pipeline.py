"""The understanding pipeline: progressive publishing, resumable retries, repair, and fallback."""

from __future__ import annotations

import hashlib
from collections.abc import Callable
from pathlib import Path

import pytest
from pydantic import BaseModel

from stepwise_engine.docx.ingest import ingest_docx
from stepwise_engine.events import MemorySink
from stepwise_engine.llm.dev_fake import DevFakeGateway
from stepwise_engine.llm.gateway import (
    ModelChoice,
    ModelGateway,
    ModelRequest,
    ModelResult,
    ProviderError,
    ProviderKeyError,
)
from stepwise_engine.pipeline.build import Published, build_section, clean_materials, during_wait
from stepwise_engine.pipeline.llm_models import LlmField, LlmSection, LlmStep, LlmUnused
from stepwise_engine.pipeline.process import Deps, run_ingest_job
from stepwise_engine.schema import (
    ByokCredentials,
    CompletedEvent,
    EncryptedKey,
    FailedEvent,
    FailureCause,
    FieldType,
    HostedCredentials,
    IngestJob,
    IngestResult,
    OutlineSection,
    Phase,
    Provider,
    SectionPublishedEvent,
)
from stepwise_engine.settings import Settings
from stepwise_engine.storage import LocalBlobStore


class ScriptedGateway:
    """Wraps the dev fake and lets a test intercept individual calls."""

    def __init__(self, hook: Callable[[int, ModelRequest[BaseModel]], None] | None = None) -> None:
        self.inner = DevFakeGateway()
        self.calls: list[ModelRequest[BaseModel]] = []
        self.hook = hook

    @property
    def choice(self) -> ModelChoice:
        return self.inner.choice

    def validate_key(self) -> None:
        return None

    def generate[T: BaseModel](self, request: ModelRequest[T]) -> ModelResult[T]:
        self.calls.append(request)  # type: ignore[arg-type]
        if self.hook:
            self.hook(len(self.calls), request)  # type: ignore[arg-type]
        return self.inner.generate(request)


def _job(store: LocalBlobStore, manuals: Path, name: str) -> IngestJob:
    data = (manuals / name).read_bytes()
    store.write(f"documents/{name}", data, "application/octet-stream")
    return IngestJob(
        job_id="job-1",
        template_id=f"tpl-{name}",
        document_blob=f"documents/{name}",
        format="docx" if name.endswith(".docx") else "pdf",
        sha256=hashlib.sha256(data).hexdigest(),
        credentials=HostedCredentials(),
    )


def _deps(store: LocalBlobStore, sink: MemorySink, gateway: ModelGateway) -> Deps:
    return Deps(
        store=store,
        events=sink,
        gateway_for=lambda _c: gateway,
        settings=Settings(shared_secret="s" * 40),
    )


def test_sections_publish_in_order_then_complete(tmp_path: Path, manuals: Path) -> None:
    store, sink = LocalBlobStore(tmp_path), MemorySink()
    run_ingest_job(
        _job(store, manuals, "chem-titration.docx"), _deps(store, sink, ScriptedGateway())
    )
    types = [e.type for e in sink.events]
    assert types[0] == "outline_ready"
    assert types[-1] == "completed"
    published = [e for e in sink.events if isinstance(e, SectionPublishedEvent)]
    assert [e.section.index for e in published] == list(range(len(published)))
    completed = sink.events[-1]
    assert isinstance(completed, CompletedEvent)
    assert [s.id for s in completed.template.sections] == [e.section.id for e in published]


def test_retry_resumes_from_first_unpublished_section(tmp_path: Path, manuals: Path) -> None:
    store = LocalBlobStore(tmp_path)
    job = _job(store, manuals, "chem-titration.docx")

    def explode_on_third_section(n: int, request: ModelRequest[BaseModel]) -> None:
        if request.output_type is LlmSection and n == 4:
            raise ProviderError("temporary outage")

    first_sink = MemorySink()
    run_ingest_job(job, _deps(store, first_sink, ScriptedGateway(explode_on_third_section)))
    failed = first_sink.events[-1]
    assert isinstance(failed, FailedEvent)
    assert failed.cause == FailureCause.PROVIDER
    assert failed.retryable
    first_published = [e.section for e in first_sink.events if isinstance(e, SectionPublishedEvent)]
    assert len(first_published) == 2

    retry_gateway = ScriptedGateway()
    retry_sink = MemorySink()
    run_ingest_job(job, _deps(store, retry_sink, retry_gateway))
    # No outline call and no calls for already-published sections.
    assert all(r.output_type is LlmSection for r in retry_gateway.calls)
    republished = [e.section for e in retry_sink.events if isinstance(e, SectionPublishedEvent)]
    assert republished[:2] == first_published  # frozen: byte-for-byte the same
    assert isinstance(retry_sink.events[-1], CompletedEvent)


def _bad_key(_n: int, _r: ModelRequest[BaseModel]) -> None:
    raise ProviderKeyError("The API key was rejected. Check that it is correct.")


def test_a_students_key_error_is_reported_as_fixable(tmp_path: Path, manuals: Path) -> None:
    store, sink = LocalBlobStore(tmp_path), MemorySink()
    job = _job(store, manuals, "physics-pendulum.pdf").model_copy(
        update={
            "credentials": ByokCredentials(
                provider=Provider.ANTHROPIC,
                key=EncryptedKey(kid="k", wrapped_key="w", iv="i", ciphertext="c"),
            )
        }
    )
    run_ingest_job(job, _deps(store, sink, ScriptedGateway(_bad_key)))
    event = sink.events[-1]
    assert isinstance(event, FailedEvent)
    assert event.cause == FailureCause.PROVIDER_KEY
    assert event.retryable
    assert "rejected" in event.message


def test_a_hosted_key_error_is_not_blamed_on_the_student(tmp_path: Path, manuals: Path) -> None:
    store, sink = LocalBlobStore(tmp_path), MemorySink()
    run_ingest_job(
        _job(store, manuals, "physics-pendulum.pdf"), _deps(store, sink, ScriptedGateway(_bad_key))
    )
    event = sink.events[-1]
    assert isinstance(event, FailedEvent)
    assert event.cause == FailureCause.PROVIDER
    assert event.code == "hosted_unavailable"
    assert event.retryable
    assert "API key was rejected" not in event.message


def test_unreadable_document_fails_cleanly(tmp_path: Path) -> None:
    store, sink = LocalBlobStore(tmp_path), MemorySink()
    data = b"this is not a docx"
    store.write("documents/bad.docx", data, "x")
    job = IngestJob(
        job_id="j",
        template_id="tpl-bad",
        document_blob="documents/bad.docx",
        format="docx",
        sha256=hashlib.sha256(data).hexdigest(),
        credentials=HostedCredentials(),
    )
    run_ingest_job(job, _deps(store, sink, ScriptedGateway()))
    event = sink.events[-1]
    assert isinstance(event, FailedEvent)
    assert event.cause == FailureCause.DOCUMENT
    assert not event.retryable


# --- build_section validation ------------------------------------------------------------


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


def _step(fields: list[str], materials: list[str] | None = None) -> LlmStep:
    return LlmStep(
        key="st",
        kind="input",
        title="Do it",
        detail="",
        safety="",
        materials=materials or [],
        fields=fields,
        source=["p8"],
        duration_minutes=0,
        during_wait="",
    )


@pytest.fixture(scope="module")
def titration(manuals: Path) -> IngestResult:
    return ingest_docx((manuals / "chem-titration.docx").read_bytes())


def _whole(ingest: IngestResult) -> OutlineSection:
    return OutlineSection(
        title="All",
        phase=Phase.IN_LAB,
        start_block=ingest.blocks[0].id,
        end_block=ingest.blocks[-1].id,
        summary="",
    )


def test_build_rejects_reused_and_unknown_candidates(titration: IngestResult) -> None:
    raw = LlmSection(
        fields=[
            _field(key="a", candidate="c1"),
            _field(key="b", candidate="c1"),
            _field(key="c", candidate="c999"),
        ],
        choices=[],
        tables=[],
        steps=[_step(["a", "b", "c"])],
        unused_candidates=[],
    )
    _, errors = build_section(
        raw, index=0, ingest=titration, outline_section=_whole(titration), published=Published()
    )
    joined = "\n".join(errors)
    assert "Candidate 'c1' is used by both" in joined
    assert "candidate 'c999' does not exist" in joined
    assert "neither used by a field nor listed as unused" in joined


def test_build_rejects_text_in_checkbox_and_bad_formula(titration: IngestResult) -> None:
    raw = LlmSection(
        fields=[
            _field(key="box", candidate="c6"),
            _field(key="avg", type="number", candidate="c22", formula="mean(s1_nothing[*][x])"),
        ],
        choices=[],
        tables=[],
        steps=[_step(["box", "avg"])],
        unused_candidates=[
            LlmUnused(candidate=c.id, reason="not needed")
            for c in titration.candidates
            if c.id not in ("c6", "c22")
        ],
    )
    section, errors = build_section(
        raw, index=0, ingest=titration, outline_section=_whole(titration), published=Published()
    )
    joined = "\n".join(errors)
    assert "is a checkbox; use a choice field" in joined
    assert "'s1_nothing' is not a table field." in joined
    avg = next(f for f in section.fields if f.id == "s1_avg")
    assert avg.formula is None  # invalid formulas are stripped, never kept


def test_build_table_field_maps_cells(titration: IngestResult) -> None:
    from stepwise_engine.pipeline.llm_models import (  # noqa: PLC0415
        LlmTable,
        LlmTableColumn,
        LlmTableRow,
    )

    raw = LlmSection(
        fields=[_field(key="data", type="table", kind="measurement")],
        choices=[],
        tables=[
            LlmTable(
                field="data",
                table="t1",
                columns=[
                    LlmTableColumn(
                        col=c,
                        key=k,
                        label=k,
                        type="number",
                        unit="",
                        decimals=-1,
                        formula="$final - $initial" if k == "volume" else "",
                    )
                    for c, k in [(1, "mass"), (2, "initial"), (3, "final"), (4, "volume")]
                ],
                rows=[LlmTableRow(row=r, key=f"trial_{r}", label=str(r)) for r in (1, 2, 3)],
            )
        ],
        steps=[_step(["data"])],
        unused_candidates=[
            LlmUnused(candidate=c.id, reason="elsewhere")
            for c in titration.candidates
            if c.table != "t1"
        ],
    )
    section, errors = build_section(
        raw, index=0, ingest=titration, outline_section=_whole(titration), published=Published()
    )
    assert errors == []
    table = section.fields[0]
    assert table.type == FieldType.TABLE
    assert table.table is not None
    assert len(table.table.cells) == 12
    assert table.table.columns[3].formula == "$final - $initial"


@pytest.mark.live_llm
def test_section_schema_fits_the_structured_output_grammar_limit() -> None:
    """The provider compiles output schemas into a size-limited grammar; LlmSection must fit."""
    import anthropic  # noqa: PLC0415

    from stepwise_engine.settings import get_settings  # noqa: PLC0415

    key = get_settings().anthropic_api_key
    if key is None:
        pytest.skip("ANTHROPIC_API_KEY is not set")
    client = anthropic.Anthropic(api_key=key.get_secret_value())
    try:
        with client.messages.stream(
            model="claude-opus-5-5",
            max_tokens=16,
            messages=[{"role": "user", "content": "Return an empty section."}],
            output_format=LlmSection,
            output_config={"effort": "low"},
        ) as stream:
            stream.get_final_message()
    except anthropic.BadRequestError as exc:
        if "grammar is too large" in str(exc):
            pytest.fail("LlmSection is too large for structured outputs; simplify it")
        raise
    except ValueError:
        pass  # compiled; the 16-token cap cut the JSON short, which is expected here


def test_during_wait_only_points_back_at_an_earlier_timed_wait() -> None:
    def s(key: str, kind: str, minutes: float = 0, during: str = "") -> LlmStep:
        return _step([]).model_copy(
            update={"key": key, "kind": kind, "duration_minutes": minutes, "during_wait": during}
        )

    steps = [
        s("cool", "wait", 10),
        s("label", "action", during="cool"),
        s("untimed", "wait"),
        s("rinse", "action", during="untimed"),
        s("early", "action", during="later"),
        s("later", "wait", 5),
    ]
    ids = {x.key: f"sec_{x.key}" for x in steps}
    got = [during_wait(x, i, steps, ids) for i, x in enumerate(steps)]
    # Valid: an earlier wait with a duration. Dropped: an untimed wait, a wait that comes later.
    assert got == [None, "sec_cool", None, None, None, None]


def test_materials_are_trimmed_and_listed_once() -> None:
    assert clean_materials(["  250 mL  Erlenmeyer flask.", "", "KHP", "khp", "Burette;"]) == [
        "250 mL Erlenmeyer flask",
        "KHP",
        "Burette",
    ]


def test_the_dev_model_puts_a_materials_line_on_the_first_step(
    tmp_path: Path, manuals: Path
) -> None:
    store, sink = LocalBlobStore(tmp_path), MemorySink()
    run_ingest_job(
        _job(store, manuals, "chem-titration.docx"), _deps(store, sink, DevFakeGateway())
    )
    steps = [
        st for e in sink.events if isinstance(e, SectionPublishedEvent) for st in e.section.steps
    ]
    with_materials = [st for st in steps if st.materials]
    assert len(with_materials) == 1
    assert "250 mL Erlenmeyer flask" in with_materials[0].materials
