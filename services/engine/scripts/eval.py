"""Evaluate the understanding pipeline against a real model on the golden corpus.

Run before and after any prompt or model change, and only ship changes that do not regress:

    ANTHROPIC_API_KEY=... uv run python scripts/eval.py [--out results.json]

For each manual it reports:
- coverage: share of detected answer spaces that became real fields (not unexplained fallbacks)
- fallback fields: answer spaces the model failed to account for after repairs
- write-back: whether filling every field renders and verifies with zero issues
- time to first section, total time, model calls, and cost

This spends real money (roughly $0.50 to $1.50 per manual on Claude Opus 5.5).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import pymupdf

from stepwise_engine.docx.ingest import ingest_docx
from stepwise_engine.events import MemorySink
from stepwise_engine.llm.anthropic_adapter import AnthropicGateway
from stepwise_engine.llm.factory import pass_models
from stepwise_engine.pdf.ingest import ingest_pdf
from stepwise_engine.pipeline.process import Deps, run_ingest_job
from stepwise_engine.pipeline.prompts import PROMPT_VERSION
from stepwise_engine.render.plan import plan_writes
from stepwise_engine.render.service import render
from stepwise_engine.schema import (
    ChoiceValue,
    CompletedEvent,
    FieldType,
    FieldValue,
    HostedCredentials,
    ImageValue,
    IngestJob,
    LabTemplate,
    RenderRequest,
    SectionPublishedEvent,
    TableValue,
)
from stepwise_engine.settings import Settings
from stepwise_engine.storage import LocalBlobStore

ROOT = Path(__file__).resolve().parents[3]
MANUALS = ROOT / "fixtures" / "manuals"


class TimedSink(MemorySink):
    def __init__(self) -> None:
        super().__init__()
        self.start = time.monotonic()
        self.first_section: float | None = None

    def send(self, event: Any) -> None:
        if isinstance(event, SectionPublishedEvent) and self.first_section is None:
            self.first_section = time.monotonic() - self.start
        super().send(event)


def sample_png() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=400, height=250)
    page.draw_line((40, 220), (380, 220))
    page.draw_line((40, 220), (40, 20))
    return page.get_pixmap(dpi=72).tobytes("png")


def sample_values(template: LabTemplate, image_blob: str) -> dict[str, FieldValue]:
    values: dict[str, FieldValue] = {}
    for section in template.sections:
        for f in section.fields:
            match f.type:
                case FieldType.NUMBER:
                    values[f.id] = "1.25"
                case FieldType.TEXT | FieldType.DATE | FieldType.INITIALS:
                    values[f.id] = "Sample answer" if f.multiline else "Sample"
                case FieldType.CHOICE if f.choice and f.choice.options:
                    values[f.id] = ChoiceValue(selected=[f.choice.options[0].key])
                case FieldType.TABLE if f.table:
                    cells: dict[str, dict[str, str]] = {}
                    for c in f.table.cells:
                        cells.setdefault(c.row, {})[c.col] = "1.5"
                    values[f.id] = TableValue(cells=cells)
                case FieldType.IMAGE:
                    values[f.id] = ImageValue(
                        blob=image_blob, content_type="image/png", width=400, height=250
                    )
                case _:
                    pass
    return values


def evaluate(
    path: Path, store: LocalBlobStore, settings: Settings, dump: Path | None = None
) -> dict[str, Any]:
    data = path.read_bytes()
    fmt = "docx" if path.suffix == ".docx" else "pdf"
    blob = f"documents/{path.name}"
    store.write(blob, data, "application/octet-stream")
    ingest = ingest_docx(data) if fmt == "docx" else ingest_pdf(data)
    job = IngestJob(
        job_id="eval",
        template_id=f"eval-{path.stem}-{int(time.time())}",
        document_blob=blob,
        format=fmt,  # type: ignore[arg-type]
        sha256=hashlib.sha256(data).hexdigest(),
        credentials=HostedCredentials(),
    )
    sink = TimedSink()
    if settings.anthropic_api_key is None:
        sys.exit("Set ANTHROPIC_API_KEY (in services/engine/.env or the environment).")
    gateway = AnthropicGateway(
        api_key=settings.anthropic_api_key.get_secret_value(), models=pass_models(settings)
    )
    run_ingest_job(job, Deps(store, sink, lambda _c: gateway, settings))
    total = time.monotonic() - sink.start
    last = sink.events[-1]
    if not isinstance(last, CompletedEvent):
        return {"manual": path.name, "ok": False, "error": last.model_dump(mode="json")}

    template = last.template
    if dump is not None:
        dump.mkdir(parents=True, exist_ok=True)
        (dump / f"{path.stem}.json").write_text(template.model_dump_json(indent=2))
    fields = [f for s in template.sections for f in s.fields]
    fallbacks = [f for f in fields if "_unmapped_" in f.id]
    candidates = len(ingest.candidates)

    store.write("images/eval.png", sample_png(), "image/png")
    values = sample_values(template, "images/eval.png")
    _, plan_issues = plan_writes(template, values, lambda v: store.read(v.blob))
    result = render(
        RenderRequest(
            template=template,
            document_blob=blob,
            values=values,
            output_blob=f"renders/{path.name}",
            output_format=fmt,  # type: ignore[arg-type]
        ),
        store,
        settings,
    )
    if dump is not None and result.ok:
        (dump / f"{path.stem}.filled{path.suffix}").write_bytes(store.read(f"renders/{path.name}"))
    return {
        "manual": path.name,
        "ok": True,
        "sections": len(template.sections),
        "fields": len(fields),
        "steps": sum(len(s.steps) for s in template.sections),
        "candidates": candidates,
        "fallback_fields": len(fallbacks),
        "coverage": round(1 - len(fallbacks) / candidates, 3) if candidates else 1.0,
        "low_confidence_fields": sum(1 for f in fields if f.confidence.value != "high"),
        "write_back_ok": result.ok and not plan_issues,
        "write_back_issues": [i.message for i in [*plan_issues, *result.issues]],
        "seconds_to_first_section": round(sink.first_section or total, 1),
        "seconds_total": round(total, 1),
        "model_calls": len(last.usage),
        "cost_usd": round(sum(u.cost_usd for u in last.usage), 4),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path)
    parser.add_argument(
        "--manuals",
        type=Path,
        default=MANUALS,
        help="folder of manuals to evaluate (default: the golden corpus)",
    )
    parser.add_argument(
        "--only", action="append", help="evaluate only this manual (file name); repeatable"
    )
    parser.add_argument(
        "--dump",
        type=Path,
        help="write each generated template, and the manual filled with sample answers, here",
    )
    parser.add_argument("--outline-model", default="claude-opus-5-5")
    parser.add_argument("--section-model", default="claude-opus-5-5")
    args = parser.parse_args()

    settings = Settings(  # pyright: ignore[reportCallIssue]
        shared_secret="eval-" + "x" * 32,
        dev_fake_model=False,
        outline_model=args.outline_model,
        section_model=args.section_model,
    )
    manuals = sorted(p for p in args.manuals.iterdir() if p.suffix in (".docx", ".pdf"))
    if args.only:
        manuals = [p for p in manuals if p.name in args.only]
    results: list[dict[str, Any]] = []
    with tempfile.TemporaryDirectory() as tmp:
        store = LocalBlobStore(Path(tmp))
        for path in manuals:
            print(f"evaluating {path.name} ...", file=sys.stderr)
            results.append(evaluate(path, store, settings, args.dump))
            print(json.dumps(results[-1], indent=2), file=sys.stderr)

    ok = [r for r in results if r["ok"]]
    summary = {
        "prompt_version": PROMPT_VERSION,
        "outline_model": args.outline_model,
        "section_model": args.section_model,
        "manuals": len(results),
        "failed": len(results) - len(ok),
        "mean_coverage": round(sum(r["coverage"] for r in ok) / len(ok), 3) if ok else 0,
        "write_back_failures": sum(1 for r in ok if not r["write_back_ok"]),
        "total_cost_usd": round(sum(r["cost_usd"] for r in ok), 2),
        "results": results,
    }
    text = json.dumps(summary, indent=2)
    if args.out:
        args.out.write_text(text + "\n")
    print(text)


if __name__ == "__main__":
    main()
