"""Convert model output into validated Lab Schema objects.

Everything the model says is checked here against what deterministic ingest found. Errors are
collected (not raised) so they can be fed back to the model in a repair pass.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from stepwise_engine import formula
from stepwise_engine.pipeline.llm_models import (
    LlmChoice,
    LlmField,
    LlmOutline,
    LlmSection,
    LlmStep,
    LlmTable,
)
from stepwise_engine.pipeline.view import block_order
from stepwise_engine.schema import (
    Anchor,
    Candidate,
    CandidateKind,
    ChoiceOption,
    ChoiceSpec,
    Confidence,
    DocxInsertAfterAnchor,
    FieldKind,
    FieldType,
    Formula,
    IngestResult,
    NumberSpec,
    Outline,
    OutlineSection,
    Passage,
    Phase,
    Section,
    Step,
    StepKind,
    TableCellAnchor,
    TableColumn,
    TableRow,
    TableSpec,
    TemplateField,
)

KEY = re.compile(r"[^a-z0-9_]+")
MAX_SECTIONS = 10
TEXT_CAPABLE = {
    CandidateKind.BLANK,
    CandidateKind.LINES,
    CandidateKind.EMPTY_CELL,
    CandidateKind.EMPTY_PARAGRAPH,
    CandidateKind.CONTENT_CONTROL,
    CandidateKind.FORM_FIELD,
    CandidateKind.BOX,
    CandidateKind.SPACE,
}
IMAGE_CAPABLE = {
    CandidateKind.EMPTY_CELL,
    CandidateKind.EMPTY_PARAGRAPH,
    CandidateKind.LINES,
    CandidateKind.BOX,
    CandidateKind.SPACE,
}


def sanitize_key(raw: str, fallback: str) -> str:
    key = KEY.sub("_", raw.strip().lower()).strip("_")
    if not key or not key[0].isalpha():
        key = f"{fallback}_{key}" if key else fallback
    return key[:48]


# ---------------------------------------------------------------------------
# Outline
# ---------------------------------------------------------------------------


def build_outline(raw: LlmOutline, ingest: IngestResult) -> tuple[Outline, list[str]]:
    """Normalize the outline into contiguous sections covering every block."""
    order = block_order(ingest)
    errors: list[str] = []
    if not ingest.blocks:
        return Outline(title=raw.title, context=raw.context, sections=[]), ["The manual is empty."]

    starts: list[tuple[int, OutlineSection]] = []
    for s in raw.sections:
        if s.start_block not in order:
            errors.append(f"Section '{s.title}' starts at unknown block '{s.start_block}'.")
            continue
        starts.append(
            (
                order[s.start_block],
                OutlineSection(
                    title=s.title.strip() or "Section",
                    phase=Phase(s.phase),
                    start_block=s.start_block,
                    end_block=s.end_block,
                    summary=s.summary.strip(),
                ),
            )
        )
    if not starts:
        errors.append("The outline has no usable sections.")
        return Outline(title=raw.title, context=raw.context, sections=[]), errors

    starts.sort(key=lambda x: x[0])
    # Deduplicate identical starts and cap the count by merging the smallest tail sections.
    unique: list[tuple[int, OutlineSection]] = []
    for idx, sec in starts:
        if unique and unique[-1][0] == idx:
            continue
        unique.append((idx, sec))
    unique = unique[:MAX_SECTIONS]
    unique[0] = (0, unique[0][1])

    blocks = ingest.blocks
    sections: list[OutlineSection] = []
    for i, (idx, sec) in enumerate(unique):
        end_idx = unique[i + 1][0] - 1 if i + 1 < len(unique) else len(blocks) - 1
        sections.append(
            sec.model_copy(update={"start_block": blocks[idx].id, "end_block": blocks[end_idx].id})
        )
    return Outline(title=raw.title.strip(), context=raw.context.strip(), sections=sections), errors


def section_candidates(ingest: IngestResult, outline_section: OutlineSection) -> list[Candidate]:
    order = block_order(ingest)
    lo, hi = order[outline_section.start_block], order[outline_section.end_block]
    return [c for c in ingest.candidates if lo <= order.get(c.location, -1) <= hi]


def section_blocks(ingest: IngestResult, outline_section: OutlineSection) -> set[str]:
    order = block_order(ingest)
    lo, hi = order[outline_section.start_block], order[outline_section.end_block]
    return {b.id for b in ingest.blocks if lo <= order[b.id] <= hi}


# ---------------------------------------------------------------------------
# Sections
# ---------------------------------------------------------------------------


@dataclass
class Published:
    """Fields and steps from sections already published (frozen)."""

    sections: list[Section] = field(default_factory=list)

    @property
    def fields(self) -> dict[str, TemplateField]:
        return {f.id: f for s in self.sections for f in s.fields}

    @property
    def step_ids(self) -> set[str]:
        return {st.id for s in self.sections for st in s.steps}


def describe_published(published: Published) -> str:
    if not published.sections:
        return "(none)"
    lines: list[str] = []
    for s in published.sections:
        lines.append(f"Section {s.index + 1}: {s.title}")
        for f in s.fields:
            extra = ""
            if f.table is not None:
                rows = ", ".join(r.key for r in f.table.rows)
                cols = ", ".join(f"{c.key}({c.type})" for c in f.table.columns)
                extra = f" rows [{rows}] columns [{cols}]"
            lines.append(f"  field {f.id}: {f.label} ({f.type.value}){extra}")
        lines.extend(f"  step {st.id}: {st.title}" for st in s.steps)
    return "\n".join(lines)


def _scope(fields: list[TemplateField]) -> formula.Scope:
    numbers = frozenset(f.id for f in fields if f.type == FieldType.NUMBER)
    tables: dict[str, formula.TableShape] = {}
    for f in fields:
        if f.table is not None:
            tables[f.id] = formula.TableShape(
                rows=frozenset(r.key for r in f.table.rows),
                numeric_cols=frozenset(c.key for c in f.table.columns if c.type == "number"),
            )
    return formula.Scope(numbers=numbers, tables=tables)


@dataclass
class _SectionBuild:
    number: int
    ingest: IngestResult
    outline_section: OutlineSection
    published: Published
    candidates: dict[str, Candidate]
    blocks: set[str]
    errors: list[str] = field(default_factory=list)
    claimed: dict[str, str] = field(default_factory=dict)  # candidate -> field key

    def claim(self, cid: str, owner: str) -> Candidate | None:
        cand = self.candidates.get(cid)
        if cand is None:
            known = {c.id for c in self.ingest.candidates}
            where = "is not in this section" if cid in known else "does not exist"
            self.errors.append(f"Field '{owner}': candidate '{cid}' {where}.")
            return None
        if cid in self.claimed and self.claimed[cid] != owner:
            self.errors.append(
                f"Candidate '{cid}' is used by both '{self.claimed[cid]}' and '{owner}'."
            )
            return None
        self.claimed[cid] = owner
        return cand


def build_section(
    raw: LlmSection,
    *,
    index: int,
    ingest: IngestResult,
    outline_section: OutlineSection,
    published: Published,
) -> tuple[Section, list[str]]:
    number = index + 1
    b = _SectionBuild(
        number=number,
        ingest=ingest,
        outline_section=outline_section,
        published=published,
        candidates={c.id: c for c in section_candidates(ingest, outline_section)},
        blocks=section_blocks(ingest, outline_section),
    )
    all_blocks = {blk.id for blk in ingest.blocks}
    sid = f"s{number}"

    choices = {c.field: c for c in raw.choices}
    tables = {t.field: t for t in raw.tables}
    field_keys = {lf.key for lf in raw.fields}
    for orphan in sorted((set(choices) | set(tables)) - field_keys):
        b.errors.append(f"Options or table layout given for unknown field '{orphan}'.")

    fields: list[TemplateField] = []
    key_to_id: dict[str, str] = {}
    for i, lf in enumerate(raw.fields):
        key = sanitize_key(lf.key, f"field{i + 1}")
        if key in key_to_id:
            key = f"{key}_{i + 1}"
        fid = f"{sid}_{key}"
        key_to_id[lf.key] = fid
        key_to_id[key] = fid
        key_to_id[fid] = fid
        built = _build_field(b, lf, fid, sid, choices.get(lf.key), tables.get(lf.key))
        if built is not None:
            fields.append(built)

    # Formulas: validate against published fields plus this section's fields.
    # Invalid formulas are reported for repair and stripped, so a fallback never keeps them.
    scope_fields = list(published.fields.values()) + fields
    scope = _scope(scope_fields)
    for f in fields:
        if f.formula is not None:
            try:
                formula.validate(f.formula.expression, scope)
            except formula.FormulaError as exc:
                b.errors.append(f"Field '{f.id}' formula '{f.formula.expression}': {exc}")
                f.formula = None
        if f.table is not None:
            numeric = frozenset(c.key for c in f.table.columns if c.type == "number")
            row_scope = formula.Scope(
                numbers=scope.numbers, tables=scope.tables, row_columns=numeric
            )
            for col in f.table.columns:
                if col.formula:
                    try:
                        formula.validate(col.formula, row_scope)
                    except formula.FormulaError as exc:
                        b.errors.append(
                            f"Field '{f.id}' column '{col.key}' formula '{col.formula}': {exc}"
                        )
                        col.formula = None

    # Steps.
    steps: list[Step] = []
    step_key_to_id: dict[str, str] = {}
    for i, ls in enumerate(raw.steps):
        step_key_to_id[ls.key] = f"{sid}_st{i + 1}"
    referenced: set[str] = set()
    for i, ls in enumerate(raw.steps):
        field_ids: list[str] = []
        for ref in ls.fields:
            fid = key_to_id.get(ref) or (ref if ref in published.fields else None)
            if fid is None:
                b.errors.append(f"Step '{ls.key}' refers to unknown field '{ref}'.")
                continue
            if fid not in field_ids:
                field_ids.append(fid)
            referenced.add(fid)
        source = [s for s in ls.source if s in all_blocks]
        bad_source = [s for s in ls.source if s not in all_blocks]
        if bad_source:
            b.errors.append(f"Step '{ls.key}' cites unknown blocks {bad_source}.")
        kind = StepKind(ls.kind)
        if field_ids and kind != StepKind.INPUT:
            kind = StepKind.INPUT
        if not field_ids and kind == StepKind.INPUT:
            kind = StepKind.ACTION
        steps.append(
            Step(
                id=f"{sid}_st{i + 1}",
                section_id=sid,
                kind=kind,
                title=ls.title.strip(),
                detail=ls.detail.strip() or None,
                safety=ls.safety.strip() or None,
                materials=clean_materials(ls.materials),
                field_ids=field_ids,
                source=source,
                duration_minutes=ls.duration_minutes
                if ls.duration_minutes and ls.duration_minutes > 0
                else None,
                during_wait=during_wait(ls, i, raw.steps, step_key_to_id),
            )
        )

    for f in fields:
        if f.id not in referenced:
            b.errors.append(f"Field '{f.id}' is not collected by any step.")

    unused = {u.candidate for u in raw.unused_candidates if u.reason.strip()}
    unexplained = [cid for cid in b.candidates if cid not in b.claimed and cid not in unused]
    if unexplained:
        b.errors.append(
            "These candidates are neither used by a field nor listed as unused with a reason: "
            + ", ".join(unexplained)
            + "."
        )

    section = Section(
        id=sid,
        index=index,
        title=outline_section.title,
        phase=outline_section.phase,
        summary=outline_section.summary,
        fields=fields,
        steps=steps,
    )
    return section, b.errors


def _build_field(
    b: _SectionBuild,
    lf: LlmField,
    fid: str,
    sid: str,
    choice_spec: LlmChoice | None,
    table_spec: LlmTable | None,
) -> TemplateField | None:
    ftype = FieldType(lf.type)
    errors_before = len(b.errors)
    anchor: Anchor | None = None
    number: NumberSpec | None = None
    choice: ChoiceSpec | None = None
    table: TableSpec | None = None

    if ftype == FieldType.TABLE:
        if table_spec is None:
            b.errors.append(f"Table field '{fid}' has no entry in tables.")
        else:
            table = _build_table(b, table_spec, fid)
    elif ftype == FieldType.CHOICE:
        options: list[ChoiceOption] = []
        if choice_spec is None:
            b.errors.append(f"Choice field '{fid}' has no entry in choices.")
        for j, opt in enumerate(choice_spec.options if choice_spec else []):
            opt_anchor: Anchor | None = None
            if opt.candidate:
                cand = b.claim(opt.candidate, fid)
                if cand is not None:
                    if cand.kind not in (CandidateKind.CHECKBOX, CandidateKind.FORM_FIELD):
                        b.errors.append(
                            f"Field '{fid}' option '{opt.key}': candidate '{cand.id}' is a "
                            f"{cand.kind.value}, not a checkbox."
                        )
                    else:
                        opt_anchor = cand.anchor
            options.append(
                ChoiceOption(
                    key=sanitize_key(opt.key, f"option{j + 1}"),
                    label=opt.label.strip(),
                    anchor=opt_anchor,
                )
            )
        if not options:
            b.errors.append(f"Choice field '{fid}' has no options.")
        if lf.candidate:
            cand = b.claim(lf.candidate, fid)
            if cand is not None:
                anchor = cand.anchor
        if any(o.anchor is None for o in options) and anchor is None:
            b.errors.append(
                f"Choice field '{fid}' has options without checkboxes and no answer space."
            )
        choice = ChoiceSpec(
            multiple=choice_spec.multiple if choice_spec else False, options=options
        )
    else:
        anchor = _single_anchor(b, lf, fid, ftype)
        if ftype == FieldType.NUMBER:
            number = NumberSpec(
                unit=lf.unit.strip() or None,
                unit_printed=lf.unit_printed,
                decimals=lf.decimals if lf.decimals >= 0 else None,
            )

    if len(b.errors) > errors_before:
        return None

    confidence = Confidence(lf.confidence)
    note = lf.confidence_note.strip() or None
    # Ingest's own doubt about a space outweighs the model's certainty: the student is asked.
    doubts = [
        cand.doubt
        for cid, owner in b.claimed.items()
        if owner == fid and (cand := b.candidates.get(cid)) is not None and cand.doubt
    ]
    if doubts and confidence == Confidence.HIGH:
        confidence = Confidence.MEDIUM
        note = note or doubts[0]
    if confidence != Confidence.HIGH and note is None:
        note = "Check that this is the right place for your answer."
    fx = lf.formula.strip()
    return TemplateField(
        id=fid,
        section_id=sid,
        label=lf.label.strip(),
        type=ftype,
        kind=FieldKind(lf.kind),
        required=lf.required,
        confidence=confidence,
        confidence_note=note,
        multiline=_is_long(b, lf),
        help=None,
        number=number,
        choice=choice,
        table=table,
        formula=Formula(expression=fx, description=fx) if fx else None,
        anchor=anchor,
        source=[s for s in lf.source if s in b.blocks or s in b.ingest.block_paths],
    )


LONG_KINDS = {
    CandidateKind.LINES,
    CandidateKind.EMPTY_PARAGRAPH,
    CandidateKind.SPACE,
    CandidateKind.BOX,
}


def _is_long(b: _SectionBuild, lf: LlmField) -> bool:
    """Long answers get a multi-line input; this follows the space the manual leaves."""
    if lf.type != "text":
        return False
    if lf.insert_after:
        return True
    cand = b.candidates.get(lf.candidate)
    return cand is not None and (cand.capacity != "short" or cand.kind in LONG_KINDS)


def _single_anchor(b: _SectionBuild, lf: LlmField, fid: str, ftype: FieldType) -> Anchor | None:
    if lf.candidate and lf.insert_after:
        b.errors.append(f"Field '{fid}' sets both candidate and insert_after; choose one.")
        return None
    if lf.candidate:
        cand = b.claim(lf.candidate, fid)
        if cand is None:
            return None
        if ftype == FieldType.IMAGE:
            if cand.kind not in IMAGE_CAPABLE:
                b.errors.append(
                    f"Image field '{fid}': candidate '{cand.id}' ({cand.kind.value}) cannot hold "
                    "an image."
                )
                return None
        elif cand.kind not in TEXT_CAPABLE:
            b.errors.append(
                f"Field '{fid}': candidate '{cand.id}' is a {cand.kind.value}; use a choice "
                "field for checkboxes."
            )
            return None
        if cand.kind == CandidateKind.FORM_FIELD and getattr(cand.anchor, "widget_type", "") in (
            "checkbox",
            "radio",
        ):
            b.errors.append(
                f"Field '{fid}': candidate '{cand.id}' is a checkbox form field; "
                "use a choice field."
            )
            return None
        return cand.anchor
    if lf.insert_after:
        if b.ingest.format != "docx":
            b.errors.append(f"Field '{fid}': insert_after is only available for DOCX manuals.")
            return None
        if lf.insert_after not in b.blocks or lf.insert_after not in b.ingest.block_paths:
            b.errors.append(
                f"Field '{fid}': insert_after block '{lf.insert_after}' is not a paragraph in "
                "this section."
            )
            return None
        path = b.ingest.block_paths[lf.insert_after]
        if lf.insert_after.startswith("t"):
            b.errors.append(f"Field '{fid}': insert_after cannot target a table.")
            return None
        slot = f"insert_after:{lf.insert_after}"
        if slot in b.claimed and b.claimed[slot] != fid:
            b.errors.append(
                f"Fields '{b.claimed[slot]}' and '{fid}' both insert after '{lf.insert_after}'."
            )
            return None
        b.claimed[slot] = fid
        return DocxInsertAfterAnchor(block=path)
    b.errors.append(f"Field '{fid}' has no candidate or insert_after location.")
    return None


def _build_table(b: _SectionBuild, spec: LlmTable, fid: str) -> TableSpec | None:
    if not spec.table:
        b.errors.append(f"Table field '{fid}' does not name its table.")
        return None
    info = next((t for t in b.ingest.tables if t.id == spec.table), None)
    if info is None or info.id not in b.blocks:
        b.errors.append(f"Table field '{fid}': table '{spec.table}' is not in this section.")
        return None
    by_cell = {(c.row, c.col): c for c in info.cells}
    columns: list[TableColumn] = []
    rows: list[TableRow] = []
    seen_cols: set[str] = set()
    seen_rows: set[str] = set()
    for j, col in enumerate(spec.columns):
        key = sanitize_key(col.key, f"col{j + 1}")
        if key in seen_cols:
            b.errors.append(f"Table field '{fid}' repeats column key '{key}'.")
            continue
        seen_cols.add(key)
        columns.append(
            TableColumn(
                key=key,
                label=col.label.strip(),
                type=col.type,
                unit=col.unit.strip() or None,
                decimals=col.decimals if col.decimals >= 0 else None,
                formula=col.formula.strip() or None,
            )
        )
    for j, row in enumerate(spec.rows):
        key = sanitize_key(row.key, f"row{j + 1}")
        if key in seen_rows:
            b.errors.append(f"Table field '{fid}' repeats row key '{key}'.")
            continue
        seen_rows.add(key)
        rows.append(TableRow(key=key, label=row.label.strip()))

    cells: list[TableCellAnchor] = []
    for col, lcol in zip(columns, spec.columns, strict=False):
        for row, lrow in zip(rows, spec.rows, strict=False):
            cell = by_cell.get((lrow.row, lcol.col))
            if cell is None:
                b.errors.append(
                    f"Table field '{fid}': table {info.id} has no cell at row {lrow.row}, "
                    f"column {lcol.col}."
                )
                continue
            if cell.candidate is None:
                continue  # pre-filled cell, e.g. a trial number
            cand = b.claim(cell.candidate, fid)
            if cand is not None:
                cells.append(TableCellAnchor(row=row.key, col=col.key, anchor=cand.anchor))
    if not cells:
        b.errors.append(f"Table field '{fid}' has no empty cells to fill.")
        return None
    return TableSpec(columns=columns, rows=rows, cells=cells)


def fallback_section(
    raw: LlmSection | None,
    *,
    index: int,
    ingest: IngestResult,
    outline_section: OutlineSection,
    published: Published,
) -> Section:
    """Last resort after repairs fail: keep every valid part and never drop an answer space.

    Invalid fields are removed; every candidate that is not accounted for becomes a low-confidence
    text field with its own step, so the student is asked about it instead of it being lost.
    """
    sid = f"s{index + 1}"
    section, _ = (
        build_section(
            raw, index=index, ingest=ingest, outline_section=outline_section, published=published
        )
        if raw is not None
        else (
            Section(
                id=sid,
                index=index,
                title=outline_section.title,
                phase=outline_section.phase,
                summary=outline_section.summary,
                fields=[],
                steps=[],
            ),
            [],
        )
    )
    valid_ids = {f.id for f in section.fields}
    steps = [
        st.model_copy(update={"field_ids": [fid for fid in st.field_ids if fid in valid_ids]})
        for st in section.steps
    ]
    referenced = {fid for st in steps for fid in st.field_ids}
    for f in section.fields:
        if f.id not in referenced:
            steps.append(
                Step(
                    id=f"{sid}_st{len(steps) + 1}",
                    section_id=sid,
                    kind=StepKind.INPUT,
                    title=f"Enter: {f.label}",
                    field_ids=[f.id],
                    source=f.source,
                )
            )

    used: set[str] = set()
    for f in section.fields:
        for a in anchors_of(f):
            used.add(a.model_dump_json())
    unused = {u.candidate for u in (raw.unused_candidates if raw else []) if u.reason.strip()}
    fields = list(section.fields)
    for cand in section_candidates(ingest, outline_section):
        if cand.id in unused or cand.anchor.model_dump_json() in used:
            continue
        fid = f"{sid}_unmapped_{cand.id}"
        is_check = cand.kind == CandidateKind.CHECKBOX or (
            getattr(cand.anchor, "widget_type", "") in ("checkbox", "radio")
        )
        fields.append(
            TemplateField(
                id=fid,
                section_id=sid,
                label=f"Answer space near: {cand.context[:80]}",
                type=FieldType.CHOICE if is_check else FieldType.TEXT,
                kind=FieldKind.RESPONSE,
                required=False,
                confidence=Confidence.LOW,
                confidence_note="Stepwise could not tell what belongs here. Check the manual.",
                multiline=cand.capacity != "short",
                choice=ChoiceSpec(
                    options=[ChoiceOption(key="checked", label="Checked", anchor=cand.anchor)]
                )
                if is_check
                else None,
                anchor=None if is_check else cand.anchor,
                source=[cand.location],
            )
        )
        steps.append(
            Step(
                id=f"{sid}_st{len(steps) + 1}",
                section_id=sid,
                kind=StepKind.INPUT,
                title="Check this answer space in the manual",
                field_ids=[fid],
                source=[cand.location],
            )
        )
    return section.model_copy(update={"fields": fields, "steps": steps})


def anchors_of(f: TemplateField) -> list[Anchor]:
    """Every write-back location of a field: its anchor, its options' boxes, its cells."""
    out: list[Anchor] = []
    if f.anchor is not None:
        out.append(f.anchor)
    if f.choice is not None:
        out.extend(o.anchor for o in f.choice.options if o.anchor is not None)
    if f.table is not None:
        out.extend(c.anchor for c in f.table.cells)
    return out


MARKER = re.compile(r"⟦[^⟧]*⟧")


def with_passages(section: Section, ingest: IngestResult) -> Section:
    """Attach the text of every block the section's steps and fields cite.

    Candidate markers are replaced with a visible blank so passages read like the manual.
    """
    cited: list[str] = []
    for item in [*section.steps, *section.fields]:
        for bid in item.source:
            if bid not in cited:
                cited.append(bid)
    by_id = {b.id: b for b in ingest.blocks}
    passages = [
        Passage(id=bid, text=MARKER.sub("_____", by_id[bid].text), page=by_id[bid].page)
        for bid in cited
        if bid in by_id
    ]
    return section.model_copy(update={"passages": passages})


def during_wait(
    ls: LlmStep, index: int, all_steps: list[LlmStep], key_to_id: dict[str, str]
) -> str | None:
    """Resolve a step's "can be done during this wait" reference, dropping invalid ones.

    Only an earlier wait step with a known duration qualifies: the runner shows these steps
    under a running timer, so the wait has to come first and have a length. An invalid
    reference only loses a convenience, so it is dropped rather than sent back for repair.
    """
    ref = ls.during_wait.strip()
    if not ref:
        return None
    earlier = {s.key: s for s in all_steps[:index]}
    wait = earlier.get(ref)
    if wait is None or wait.kind != "wait" or wait.duration_minutes <= 0:
        return None
    return key_to_id[ref]


def clean_materials(items: list[str]) -> list[str]:
    """Trimmed, non-empty, and each item once (case-insensitive), in the manual's order."""
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        name = " ".join(item.split()).strip(" .;,")
        if name and name.lower() not in seen:
            seen.add(name.lower())
            out.append(name[:80])
    return out[:20]
