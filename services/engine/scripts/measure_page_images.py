"""Measure how much of a lab's model cost is the PDF's page images (spec/Tech.md, LLM usage:
"Page images only where they help").

Every pass sends the whole PDF (its text and an image of every page) plus Stepwise's text view.
Sending page images only for the pages that need them is worth building only if the images are
at least 30% of the cost. This counts the input tokens of each manual with and without the PDF
using the free token-counting endpoint, so no model runs and nothing is billed.

Run:
    ANTHROPIC_API_KEY=... uv run python scripts/measure_page_images.py [--manuals DIR] \
        [--only NAME ...] [--costs eval-results.json] [--out measurements.json]

With --costs (the JSON written by scripts/eval.py), each manual's measured cost and call count
turn the token counts into the images' share of the whole lab's cost.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import anthropic

from stepwise_engine.llm.anthropic_adapter import message_content
from stepwise_engine.llm.gateway import ANTHROPIC_MODELS, DocumentPayload
from stepwise_engine.pdf.ingest import ingest_pdf
from stepwise_engine.pipeline import prompts
from stepwise_engine.pipeline.view import document_view
from stepwise_engine.settings import Settings

ROOT = Path(__file__).resolve().parents[3]
MANUALS = ROOT / "fixtures" / "manuals"
THRESHOLD = 0.30


def count(client: anthropic.Anthropic, model: str, document: DocumentPayload) -> int:
    content = message_content(document, "Outline this manual.")
    result = client.messages.count_tokens(
        model=model,
        system=[{"type": "text", "text": prompts.SYSTEM}],
        messages=[{"role": "user", "content": content}],  # type: ignore[list-item]
    )
    return result.input_tokens


def measure(client: anthropic.Anthropic, model: str, path: Path) -> dict[str, Any]:
    data = path.read_bytes()
    ingest = ingest_pdf(data)
    view = document_view(ingest)
    with_pdf = count(client, model, DocumentPayload(view=view, pdf=data))
    text_only = count(client, model, DocumentPayload(view=view, pdf=None))
    pdf_tokens = with_pdf - text_only
    return {
        "file": path.name,
        "pages": ingest.page_count,
        "input_tokens": with_pdf,
        "input_tokens_text_only": text_only,
        "pdf_tokens": pdf_tokens,
        "pdf_tokens_per_page": round(pdf_tokens / max(ingest.page_count or 1, 1)),
        "pdf_share_of_input": round(pdf_tokens / with_pdf, 3),
    }


def cost_share(row: dict[str, Any], run: dict[str, Any], model: str) -> float | None:
    """The PDF's share of a measured lab: written to the cache once, then read on each pass."""
    total, calls = run.get("cost_usd"), run.get("model_calls")
    if not total or not calls:
        return None
    p = ANTHROPIC_MODELS[model].pricing
    pdf_cost = (
        row["pdf_tokens"] / 1e6 * (p.cache_write_per_mtok + (calls - 1) * p.cache_read_per_mtok)
    )
    return round(min(pdf_cost / total, 1.0), 3)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--manuals", type=Path, default=MANUALS)
    parser.add_argument("--only", action="append", help="file name to measure (repeatable)")
    parser.add_argument("--costs", type=Path, help="results JSON from scripts/eval.py")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()

    settings = Settings(shared_secret="measure-" + "x" * 32)  # pyright: ignore[reportCallIssue]
    if settings.anthropic_api_key is None:
        sys.exit("Set ANTHROPIC_API_KEY (token counting is free, but needs a key).")
    client = anthropic.Anthropic(api_key=settings.anthropic_api_key.get_secret_value())
    model = settings.section_model
    runs: dict[str, dict[str, Any]] = {}
    if args.costs:
        results = json.loads(args.costs.read_text())["results"]
        runs = {name: r for r in results if (name := r.get("manual") or r.get("file"))}

    rows: list[dict[str, Any]] = []
    for path in sorted(args.manuals.rglob("*.pdf")):
        if args.only and path.name not in args.only:
            continue
        try:
            row = measure(client, model, path)
        except Exception as exc:  # a broken file shouldn't stop the survey
            print(f"{path.name}: {exc}", file=sys.stderr)
            continue
        if path.name in runs:
            row["pdf_share_of_cost"] = cost_share(row, runs[path.name], model)
        rows.append(row)
        print(json.dumps(row), file=sys.stderr)

    if not rows:
        sys.exit("No PDF manuals measured.")
    pdf = sum(r["pdf_tokens"] for r in rows)
    total = sum(r["input_tokens"] for r in rows)
    costs = [r["pdf_share_of_cost"] for r in rows if r.get("pdf_share_of_cost") is not None]
    input_share = round(pdf / total, 3)
    cost_median = sorted(costs)[len(costs) // 2] if costs else None
    share = cost_median if cost_median is not None else input_share
    summary = {
        "model": model,
        "manuals": len(rows),
        "pdf_share_of_input": input_share,
        "pdf_share_of_cost_median": cost_median,
        "threshold": THRESHOLD,
        "build_page_routing": share >= THRESHOLD,
        "results": rows,
    }
    text = json.dumps(summary, indent=2)
    if args.out:
        args.out.write_text(text + "\n")
    print(text)


if __name__ == "__main__":
    main()
