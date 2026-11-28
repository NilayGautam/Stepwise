"""The structured text view of a manual that the model reads."""

from __future__ import annotations

from stepwise_engine.schema import Candidate, IngestResult


def candidate_line(c: Candidate) -> str:
    where = f"{c.table} r{c.row} c{c.col}" if c.table is not None else f"in {c.location}"
    doubt = f" | unsure: {c.doubt}" if c.doubt else ""
    return f"{c.id} | {c.kind.value} | {where} | capacity {c.capacity} | {c.context[:140]}{doubt}"


def document_view(ingest: IngestResult) -> str:
    """Render the manual as blocks plus a candidate list. Deterministic, so it caches well."""
    pages = f", {ingest.page_count} pages" if ingest.page_count else ""
    lines = [
        f"# MANUAL ({ingest.format.upper()}{pages})",
        "",
    ]
    for block in ingest.blocks:
        lines.append(f"[{block.id}] {block.text}")
    lines += ["", "# CANDIDATES (id | kind | where | capacity | context)"]
    lines += [candidate_line(c) for c in ingest.candidates]
    return "\n".join(lines)


def block_order(ingest: IngestResult) -> dict[str, int]:
    return {b.id: i for i, b in enumerate(ingest.blocks)}
