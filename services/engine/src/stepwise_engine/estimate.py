"""Estimate what processing a manual will cost on a given provider's key."""

from __future__ import annotations

from stepwise_engine.docx.ingest import ingest_docx
from stepwise_engine.llm.gateway import ALLOWLIST, ProviderKeyError
from stepwise_engine.pdf.ingest import ingest_pdf
from stepwise_engine.pipeline.view import document_view
from stepwise_engine.schema import CostEstimateRequest, CostEstimateResponse
from stepwise_engine.storage import BlobStore

CHARS_PER_TOKEN = 3.6
PDF_TOKENS_PER_PAGE = 1800  # page image plus extracted text, as the model receives it
OUTPUT_TOKENS_PER_CALL = (6000, 14000)  # structured output plus reasoning, low and high


def estimate(request: CostEstimateRequest, store: BlobStore) -> CostEstimateResponse:
    choice = ALLOWLIST.get(request.provider)
    if choice is None:
        msg = "This AI provider is not supported yet."
        raise ProviderKeyError(msg)
    data = store.read(request.document_blob)
    ingest = ingest_docx(data) if request.format == "docx" else ingest_pdf(data)
    doc_tokens = len(document_view(ingest)) / CHARS_PER_TOKEN
    if request.format == "pdf" and ingest.page_count:
        doc_tokens += ingest.page_count * PDF_TOKENS_PER_PAGE
    headings = sum(1 for b in ingest.blocks if len(b.text) < 50 and "⟦" not in b.text)
    sections = max(2, min(10, headings // 2 or 2))
    p = choice.pricing

    def cost(calls: int, out_per_call: int, repairs: float) -> float:
        total_calls = calls * (1 + repairs)
        write = doc_tokens * p.cache_write_per_mtok / 1e6
        reads = doc_tokens * (total_calls - 1) * p.cache_read_per_mtok / 1e6
        tasks = total_calls * 2500 * p.input_per_mtok / 1e6
        out = total_calls * out_per_call * p.output_per_mtok / 1e6
        return write + reads + tasks + out

    low = cost(1 + max(2, sections - 2), OUTPUT_TOKENS_PER_CALL[0], 0.0)
    high = cost(1 + sections + 2, OUTPUT_TOKENS_PER_CALL[1], 0.3)
    return CostEstimateResponse(
        provider=request.provider,
        model=choice.model,
        low_usd=round(low, 2),
        high_usd=round(max(high, low + 0.01), 2),
        page_count=ingest.page_count,
    )
