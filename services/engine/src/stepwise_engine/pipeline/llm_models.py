"""Structured-output shapes the model fills in.

Kept deliberately small for structured-output grammars: no dicts, no unions, and no nullable
properties. "Not applicable" is an empty string, -1 for integers, or 0 for durations; choice and
table details live in their own lists that reference a field by key. ``pipeline/build.py`` converts
these into the Lab Schema and validates them.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid")


PhaseLit = Literal["pre_lab", "in_lab", "post_lab", "reference"]


class LlmOutlineSection(_M):
    title: str = Field(description="Short section title, e.g. 'Pre-lab questions'.")
    phase: PhaseLit
    start_block: str = Field(description="Id of the first block in this section.")
    end_block: str = Field(description="Id of the last block in this section.")
    summary: str = Field(description="One sentence on what the student does in this section.")


class LlmOutline(_M):
    title: str = Field(description="The lab's title.")
    context: str = Field(
        description="Document-wide facts later passes need: number of trials, units, sample "
        "names, recurring tables, which questions are graded. Plain sentences, at most 120 words."
    )
    sections: list[LlmOutlineSection]


class LlmField(_M):
    key: str = Field(description="snake_case key unique within this section.")
    label: str = Field(description="What the student enters, as a short label.")
    type: Literal["text", "number", "table", "choice", "image", "date", "initials"]
    kind: Literal["measurement", "calculation", "response", "administrative"]
    required: bool
    confidence: Literal["high", "medium", "low"]
    confidence_note: str = Field(description="What to double-check when not high, else ''.")
    candidate: str = Field(
        description="Candidate id where the value is written; '' for table and choice fields."
    )
    insert_after: str = Field(
        description="DOCX only: block id of a question with no answer space, whose answer goes in "
        "a new paragraph after it. Otherwise ''."
    )
    unit: str = Field(description="Unit for numbers, e.g. 'g', else ''.")
    unit_printed: bool = Field(description="True if the manual prints the unit next to the blank.")
    decimals: int = Field(description="Decimal places the manual asks for, or -1.")
    formula: str = Field(description="Only if the manual defines this value by a formula, else ''.")
    source: list[str] = Field(description="Block ids this field comes from.")


class LlmOption(_M):
    key: str = Field(description="snake_case key, e.g. 'yes'.")
    label: str
    candidate: str = Field(description="Checkbox candidate id for this option, or ''.")


class LlmChoice(_M):
    field: str = Field(description="Key of the choice field these options belong to.")
    multiple: bool
    options: list[LlmOption]


class LlmTableColumn(_M):
    col: int = Field(description="Column index in the table.")
    key: str = Field(description="snake_case key, e.g. 'mass_khp'.")
    label: str
    type: Literal["text", "number"]
    unit: str = Field(description="Unit, or ''.")
    decimals: int = Field(description="Decimal places, or -1.")
    formula: str = Field(
        description="Per-row formula from other columns of the same row using $column_key, "
        "e.g. '$final - $initial', or ''."
    )


class LlmTableRow(_M):
    row: int = Field(description="Row index in the table.")
    key: str = Field(description="snake_case key, e.g. 'trial_1'.")
    label: str


class LlmTable(_M):
    field: str = Field(description="Key of the table field this layout belongs to.")
    table: str = Field(description="Table id, e.g. 't3'.")
    columns: list[LlmTableColumn]
    rows: list[LlmTableRow]


class LlmStep(_M):
    key: str
    title: str = Field(description="Short imperative instruction, at most 12 words.")
    detail: str = Field(description="At most two short sentences, or ''.")
    safety: str = Field(description="A safety note quoted from the manual, or ''.")
    materials: list[str] = Field(
        description="Equipment and materials this step needs, as the manual names them."
    )
    fields: list[str] = Field(description="Field keys (this section) or ids (earlier sections).")
    source: list[str] = Field(description="Block ids this step comes from.")
    wait_minutes: float = Field(
        description="For passive waiting, the waiting time the manual gives; else 0."
    )
    during_wait: str = Field(
        description="Key of an earlier wait step in this section that this step can safely be "
        "done during, or ''."
    )


class LlmUnused(_M):
    candidate: str
    reason: str = Field(description="Why this is not an input, e.g. 'instructor use only'.")


class LlmSection(_M):
    fields: list[LlmField]
    choices: list[LlmChoice] = Field(description="Options for every choice field.")
    tables: list[LlmTable] = Field(description="Layout for every table field.")
    steps: list[LlmStep]
    unused_candidates: list[LlmUnused]


# The figure pass: a small separate call (``pipeline/figures.py``), so the section schema stays
# inside the structured-output grammar limit.


class LlmFigureUse(_M):
    step: str = Field(description="Step id.")
    figure: str = Field(description="Figure id.")


class LlmFigurePicks(_M):
    uses: list[LlmFigureUse]
