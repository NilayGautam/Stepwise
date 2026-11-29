"""A deterministic stand-in for a real model, for local development and CI only.

It reads Stepwise's own document view (a format this codebase controls) and produces plausible
outlines and sections straight from the detected candidates. It is not an AI and does not
understand the manual; it exists so the full app can run end to end without an API key.
Enabled only with STEPWISE_DEV_FAKE_MODEL=true, which production never sets.
"""

from __future__ import annotations

import re
import textwrap
import time
from collections import defaultdict
from dataclasses import dataclass

from pydantic import BaseModel

from stepwise_engine.llm.gateway import (
    ModelChoice,
    ModelPricing,
    ModelRequest,
    ModelResult,
    ProviderKeyError,
)
from stepwise_engine.pipeline.llm_models import (
    LlmChoice,
    LlmField,
    LlmFigurePicks,
    LlmFigureUse,
    LlmOption,
    LlmOutline,
    LlmOutlineSection,
    LlmSection,
    LlmStep,
    LlmTable,
    LlmTableColumn,
    LlmTableRow,
)
from stepwise_engine.schema import Provider, Usage

BLOCK = re.compile(r"^\[(?P<id>[^\]]+)\] (?P<text>.*)$")
CAND = re.compile(
    r"^(?P<id>c\d+) \| (?P<kind>\w+) \| "
    r"(?:(?P<table>t\d+) r(?P<row>\d+) c(?P<col>\d+)|in (?P<loc>\S+))"
    r" \| capacity (?P<cap>\w+) \| (?P<ctx>.*)$"
)
RANGE = re.compile(r"It spans blocks (?P<start>\S+) through (?P<end>\S+)\.")
SECTION_NO = re.compile(r"This is section (?P<n>\d+) of")
HEADING = re.compile(r"^[A-Z][A-Za-z0-9 ,:&()/-]{2,48}$")
WAIT_SENTENCE = re.compile(
    r"(?:Let|Leave|Allow)[^.]{0,60}?\b(?:stand|sit|cool|rest)\b[^.]{0,30}?(\d+)\s*minutes?[^.]*\.?",
    re.I,
)
SAFETY_WORDS = re.compile(r"\b(goggles|corrosive|caution|warning|hazard)", re.I)
NUMBERISH = re.compile(
    r"\((g|mL|s|m|cm|kg|M|mol|C|K|%)\)|\b(mass|volume|time|temperature|reading|length|period)\b",
    re.I,
)

FAKE_CHOICE = ModelChoice(
    provider=Provider.ANTHROPIC,
    model="dev-fake",
    pricing=ModelPricing(0, 0, 0, 0),
)


@dataclass
class _Cand:
    id: str
    kind: str
    table: str | None
    row: int | None
    col: int | None
    loc: str | None
    capacity: str
    context: str


def _parse_view(view: str) -> tuple[list[tuple[str, str]], list[_Cand]]:
    blocks: list[tuple[str, str]] = []
    cands: list[_Cand] = []
    section = "blocks"
    current: tuple[str, list[str]] | None = None
    for line in view.splitlines():
        if line.startswith("# CANDIDATES"):
            if current:
                blocks.append((current[0], "\n".join(current[1])))
                current = None
            section = "cands"
            continue
        if section == "blocks":
            m = BLOCK.match(line)
            if m:
                if current:
                    blocks.append((current[0], "\n".join(current[1])))
                current = (m["id"], [m["text"]])
            elif current and line:
                current[1].append(line)
        else:
            m = CAND.match(line)
            if m:
                cands.append(
                    _Cand(
                        m["id"],
                        m["kind"],
                        m["table"],
                        int(m["row"]) if m["row"] else None,
                        int(m["col"]) if m["col"] else None,
                        m["loc"],
                        m["cap"],
                        m["ctx"],
                    )
                )
    if current:
        blocks.append((current[0], "\n".join(current[1])))
    return blocks, cands


def _label(context: str, cid: str) -> str:
    """The words right before a blank, e.g. "Section" in "Name: ___ Section: ___"."""
    before = context.split(f"⟦{cid}", maxsplit=1)[0]
    before = re.sub(r"⟦[^⟧]*⟧|_{2,}", "|", before).split("|")[-1]
    before = re.sub(r"^\s*(\(?\d+[.)]|\(?[a-h][.)])\s*", "", before)
    before = before.strip().rstrip(":?").strip()
    words = before.split()
    label = " ".join(words[-6:]) if words else "Answer"
    return (label[:1].upper() + label[1:])[:60] or "Answer"


def _key(text: str, fallback: str) -> str:
    k = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return (k or fallback)[:30]


# A manual containing this phrase makes the fake model act out a rejected API key, so end-to-end
# tests can cover what students see when the key fails (e2e/key-failure.spec.ts).
REJECT_KEY_MARKER = "STEPWISE DEV REJECT THE KEY"
FIGURE_LINE = re.compile(r"^(?P<id>fig\d+) \| after ", re.MULTILINE)
STEP_LINE = re.compile(r"^(?P<id>s\d+_st\d+) \| ", re.MULTILINE)
MATERIALS_LINE = re.compile(r"(?:Materials|Equipment|Apparatus)\s*:\s*(.+)", re.IGNORECASE)


class DevFakeGateway:
    @property
    def choice(self) -> ModelChoice:
        return FAKE_CHOICE

    def validate_key(self) -> None:
        return None

    def generate[T: BaseModel](self, request: ModelRequest[T]) -> ModelResult[T]:
        if request.output_type is LlmFigurePicks:
            # Every figure on the section's first step, so pages show figures locally; a real
            # model is choosier.
            first = STEP_LINE.search(request.task)
            uses = (
                [
                    LlmFigureUse(step=first["id"], figure=m["id"])
                    for m in FIGURE_LINE.finditer(request.task)
                ]
                if first
                else []
            )
            usage = Usage(provider=Provider.ANTHROPIC, model="dev-fake")
            return ModelResult(
                output=request.output_type.model_validate(LlmFigurePicks(uses=uses).model_dump()),
                usage=usage,
            )
        assert request.document is not None
        if REJECT_KEY_MARKER in request.document.view:
            # As long as a real rejected call takes, so the page sees the run under way first.
            time.sleep(0.8)
            raise ProviderKeyError("The API key was rejected. Check that it is correct.")
        blocks, cands = _parse_view(request.document.view)
        if request.output_type is LlmOutline:
            out: BaseModel = self._outline(blocks)
        elif request.output_type is LlmSection:
            out = self._section(request.task, blocks, cands)
        else:
            msg = f"dev fake cannot produce {request.output_type.__name__}"
            raise NotImplementedError(msg)
        usage = Usage(provider=Provider.ANTHROPIC, model="dev-fake")
        return ModelResult(output=request.output_type.model_validate(out.model_dump()), usage=usage)

    def _outline(self, blocks: list[tuple[str, str]]) -> LlmOutline:
        starts: list[tuple[str, str]] = []
        for bid, text in blocks:
            if not starts or (HEADING.match(text.strip()) and "⟦" not in text):
                starts.append((bid, text.strip()))
        starts = starts[:8]
        sections: list[LlmOutlineSection] = []
        ids = [b for b, _ in blocks]
        for i, (bid, title) in enumerate(starts):
            end = ids[ids.index(starts[i + 1][0]) - 1] if i + 1 < len(starts) else ids[-1]
            lower = title.lower()
            phase = (
                "pre_lab"
                if "pre" in lower or i == 0
                else "post_lab"
                if any(w in lower for w in ("analysis", "question", "conclusion", "discussion"))
                else "in_lab"
            )
            sections.append(
                LlmOutlineSection(
                    title=title if i else "Getting started",
                    phase=phase,  # type: ignore[arg-type]
                    start_block=bid,
                    end_block=end,
                    summary=f"Work through {title.lower() if i else 'the header'}.",
                )
            )
        title = blocks[0][1].strip() if blocks else "Lab"
        return LlmOutline(
            title=title, context="(dev fake model: no real understanding)", sections=sections
        )

    def _section(self, task: str, blocks: list[tuple[str, str]], cands: list[_Cand]) -> LlmSection:
        m = RANGE.search(task)
        assert m is not None
        ids = [b for b, _ in blocks]
        lo, hi = ids.index(m["start"]), ids.index(m["end"])
        in_range = set(ids[lo : hi + 1])
        mine = [c for c in cands if (c.table or c.loc) in in_range]
        text_of = dict(blocks)

        fields: list[LlmField] = []
        choices: list[LlmChoice] = []
        tables: list[LlmTable] = []
        steps: list[LlmStep] = []
        used: set[str] = set()

        def field(key: str, label: str, ftype: str, kind: str, source: list[str]) -> LlmField:
            f = LlmField(
                key=key,
                label=label,
                type=ftype,  # type: ignore[arg-type]
                kind=kind,  # type: ignore[arg-type]
                required=True,
                confidence="high",
                confidence_note="",
                candidate="",
                insert_after="",
                unit="",
                unit_printed=False,
                decimals=-1,
                formula="",
                source=source,
            )
            fields.append(f)
            return f

        def step(
            key: str,
            title: str,
            field_keys: list[str],
            source: list[str],
            minutes: float,
            safety: str = "",
            kind: str = "",
            during_wait: str = "",
        ):
            steps.append(
                LlmStep(
                    key=key,
                    title=textwrap.shorten(title, 80, placeholder="..."),
                    detail="",
                    safety=safety,
                    materials=[],
                    fields=field_keys,
                    source=source,
                    wait_minutes=minutes if kind == "wait" else 0,
                    during_wait=during_wait,
                )
            )

        # Tables: one table field per table, from its header row.
        by_table: dict[str, list[_Cand]] = defaultdict(list)
        for c in mine:
            if c.table and c.kind == "empty_cell":
                by_table[c.table].append(c)
        for tid, tcands in by_table.items():
            grid_lines = text_of.get(tid, "").splitlines()[1:]
            grid = [ln.split(": ", 1)[1].split(" | ") if ": " in ln else [] for ln in grid_lines]
            header = grid[0] if grid else []
            cols = sorted({c.col for c in tcands if c.col is not None})
            rows = sorted({c.row for c in tcands if c.row is not None})
            f = field(f"table_{tid}", "Data table", "table", "measurement", [tid])
            tables.append(
                LlmTable(
                    field=f.key,
                    table=tid,
                    columns=[
                        LlmTableColumn(
                            col=col,
                            key=_key(
                                header[col] if col < len(header) else f"col {col}", f"col{col}"
                            ),
                            label=header[col] if col < len(header) else f"Column {col + 1}",
                            type="number",
                            unit="",
                            decimals=-1,
                            formula="",
                        )
                        for col in cols
                    ],
                    rows=[
                        LlmTableRow(
                            row=row,
                            key=f"row_{row}",
                            label=(grid[row][0] if row < len(grid) and grid[row] else f"Row {row}"),
                        )
                        for row in rows
                    ],
                )
            )
            used.update(c.id for c in tcands)
            step(f"st_{tid}", "Record your measurements in the data table", [f.key], [tid], 10)

        # Checkboxes on the same block become one choice field.
        boxes: dict[str, list[_Cand]] = defaultdict(list)
        for c in mine:
            is_form_box = c.kind == "form_field" and re.search(r"\((checkbox|radio)", c.context)
            if (c.kind == "checkbox" or is_form_box) and c.id not in used:
                boxes[c.loc or c.table or "?"].append(c)
        for loc, group in boxes.items():
            f = field(
                f"choice_{group[0].id}",
                _label(group[0].context, group[0].id),
                "choice",
                "response",
                [loc],
            )
            options: list[LlmOption] = []
            for c in group:
                after = c.context.split(f"⟦{c.id}:☐⟧", 1)[-1].strip() if ":☐⟧" in c.context else ""
                fallback = "Yes" if len(group) == 1 else f"Option {len(options) + 1}"
                word = re.split(r"[⟦\s]", after, maxsplit=1)[0] or fallback
                options.append(LlmOption(key=_key(word, f"opt{c.id}"), label=word, candidate=c.id))
            multiple = len(group) > 1 and not any(o.label.lower() in ("yes", "no") for o in options)
            choices.append(LlmChoice(field=f.key, multiple=multiple, options=options))
            used.update(c.id for c in group)
            step(f"st_{f.key}", f"Answer: {f.label}", [f.key], [loc], 1)

        for c in mine:
            if c.id in used:
                continue
            label = _label(c.context, c.id)
            if c.kind == "box":
                ftype, kind = "image", "response"
            elif c.capacity == "long":
                ftype, kind = "text", "response"
            elif re.search(r"\bdate\b", label, re.I):
                ftype, kind = "date", "administrative"
            elif re.search(r"\b(name|section|partner)\b", label, re.I):
                ftype, kind = "text", "administrative"
            elif NUMBERISH.search(c.context):
                ftype, kind = "number", "measurement"
            else:
                ftype, kind = "text", "response"
            source = [c.loc or c.table or ""]
            f = field(f"f_{c.id}", label, ftype, kind, source)
            f.candidate = c.id
            step(f"st_{c.id}", f"Fill in: {label}", [f.key], source, 2)

        if not steps:
            # Quote a caution word for word, as the real model is told to.
            caution = next(
                (
                    text_of.get(i, "")
                    for i in ids[lo : hi + 1]
                    if SAFETY_WORDS.search(text_of.get(i, ""))
                ),
                "",
            )
            # Passive waiting ("let it stand for 5 minutes") becomes a timed wait step, and
            # reading the rest of the section can happen during it.
            wait = next(
                (
                    (i, m)
                    for i in ids[lo : hi + 1]
                    if (m := WAIT_SENTENCE.search(text_of.get(i, "")))
                ),
                None,
            )
            if wait:
                block, m = wait
                step("wait", m.group(0).rstrip("."), [], [block], float(m.group(1)), kind="wait")
            step(
                "read",
                "Read this section of the manual",
                [],
                [ids[lo]],
                3,
                safety=caution[:400],
                during_wait="wait" if wait else "",
            )
        # A "Materials: a, b, c" line goes on the section's first step.
        listed = next(
            (m for i in ids[lo : hi + 1] if (m := MATERIALS_LINE.search(text_of.get(i, "")))),
            None,
        )
        if listed and steps:
            items = [x.strip() for x in re.split(r"[,;]", listed.group(1)) if x.strip()]
            steps[0] = steps[0].model_copy(update={"materials": items})
        return LlmSection(
            fields=fields, choices=choices, tables=tables, steps=steps, unused_candidates=[]
        )
