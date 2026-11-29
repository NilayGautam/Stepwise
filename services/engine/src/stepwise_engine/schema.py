"""The Lab Schema: the single source of truth for Stepwise's structured data.

Everything the engine produces or consumes is defined here, once.
The web app's TypeScript types are generated from the JSON Schema exported from these models
(see ``scripts/export_schema.py``), so nobody hand-writes the same type twice.
"""

from __future__ import annotations

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

SCHEMA_VERSION = 1


class Model(BaseModel):
    """Base model: strict about unknown keys so schema drift is caught early."""

    # Serialized output always includes defaulted fields, so the exported schema marks them
    # required; the generated TypeScript types are then exact.
    model_config = ConfigDict(
        extra="forbid", frozen=False, json_schema_serialization_defaults_required=True
    )


# ---------------------------------------------------------------------------
# Geometry
# ---------------------------------------------------------------------------


class Rect(Model):
    """A PDF rectangle in PDF points, origin top-left (PyMuPDF convention)."""

    x0: float
    y0: float
    x1: float
    y1: float


# ---------------------------------------------------------------------------
# Anchors: exact write-back locations
# ---------------------------------------------------------------------------


class DocxSpanAnchor(Model):
    """A character range inside a paragraph, usually a run of underscores."""

    kind: Literal["docx_span"] = "docx_span"
    block: str = Field(description="Element path of the paragraph inside the document body.")
    start: int = Field(description="Start character offset within the paragraph text model.")
    end: int = Field(description="End character offset (exclusive).")


class DocxParagraphAnchor(Model):
    """An empty paragraph that the value is written into."""

    kind: Literal["docx_paragraph"] = "docx_paragraph"
    block: str


class DocxLinesAnchor(Model):
    """Consecutive paragraphs that consist only of underscores (a multi-line answer area)."""

    kind: Literal["docx_lines"] = "docx_lines"
    blocks: list[str]


class DocxInsertAfterAnchor(Model):
    """A new paragraph inserted after a question that has no answer space."""

    kind: Literal["docx_insert_after"] = "docx_insert_after"
    block: str


class DocxCellAnchor(Model):
    """An empty table cell."""

    kind: Literal["docx_cell"] = "docx_cell"
    table: str = Field(description="Element path of the table.")
    row: int
    col: int


class DocxCheckboxAnchor(Model):
    """A checkbox glyph inside a paragraph, or a checkbox content control."""

    kind: Literal["docx_checkbox"] = "docx_checkbox"
    block: str
    offset: int = Field(description="Character offset of the glyph within the paragraph text.")


class DocxContentControlAnchor(Model):
    """A plain-text content control (w:sdt)."""

    kind: Literal["docx_sdt"] = "docx_sdt"
    path: str = Field(description="Element path of the w:sdt element.")


class DocxTextBoxAnchor(Model):
    """An empty text box, written into like a small page of its own."""

    kind: Literal["docx_textbox"] = "docx_textbox"
    path: str = Field(
        description="Element path of the w:txbxContent. When Word also stored an old-style (VML) "
        "copy of the box, this is the modern (DrawingML) one, and the copy is dropped on write."
    )


class DocxCanvasAnchor(Model):
    """An empty drawing canvas, replaced by the student's picture."""

    kind: Literal["docx_canvas"] = "docx_canvas"
    path: str = Field(description="Element path of the w:drawing that holds the canvas.")


class DocxAreaAnchor(Model):
    """Consecutive empty paragraphs that together leave room for a drawing or a long answer."""

    kind: Literal["docx_area"] = "docx_area"
    blocks: list[str] = Field(description="Element paths of the paragraphs, in order.")


class PdfWidgetAnchor(Model):
    """An AcroForm field widget."""

    kind: Literal["pdf_widget"] = "pdf_widget"
    page: int
    name: str
    widget_type: Literal["text", "checkbox", "radio", "choice"]
    on_state: str | None = Field(
        default=None, description="Export value that marks a checkbox or radio as selected."
    )


class PdfRegionAnchor(Model):
    """A region of a flat PDF page where text or an image is written."""

    kind: Literal["pdf_region"] = "pdf_region"
    page: int
    rect: Rect
    baselines: list[float] = Field(
        default_factory=list,
        description="For answer lines: the y coordinate of each line, so text sits on them.",
    )
    skew: float = Field(
        default=0.0,
        description=(
            "Tilt of a scanned page in degrees. When not zero, rect and baselines are on the "
            "page straightened about its center, and writes are rotated back by this angle."
        ),
    )


class PdfCheckboxAnchor(Model):
    """A drawn or glyph checkbox on a flat PDF page."""

    kind: Literal["pdf_checkbox"] = "pdf_checkbox"
    page: int
    rect: Rect
    skew: float = Field(default=0.0, description="Tilt of a scanned page, as for pdf_region.")


Anchor = Annotated[
    DocxSpanAnchor
    | DocxParagraphAnchor
    | DocxLinesAnchor
    | DocxInsertAfterAnchor
    | DocxCellAnchor
    | DocxCheckboxAnchor
    | DocxContentControlAnchor
    | DocxTextBoxAnchor
    | DocxCanvasAnchor
    | DocxAreaAnchor
    | PdfWidgetAnchor
    | PdfRegionAnchor
    | PdfCheckboxAnchor,
    Field(discriminator="kind"),
]


# ---------------------------------------------------------------------------
# Candidates: what deterministic ingest finds
# ---------------------------------------------------------------------------


class CandidateKind(StrEnum):
    BLANK = "blank"  # underscores or a drawn answer line
    LINES = "lines"  # several answer lines
    EMPTY_CELL = "empty_cell"
    EMPTY_PARAGRAPH = "empty_paragraph"
    CHECKBOX = "checkbox"
    CONTENT_CONTROL = "content_control"
    FORM_FIELD = "form_field"
    BOX = "box"  # an empty drawn rectangle, often for a graph or sketch
    SPACE = "space"  # empty vertical space under a question in a PDF


class Candidate(Model):
    id: str = Field(description="Stable id such as 'c12'.")
    kind: CandidateKind
    anchor: Anchor
    location: str = Field(description="Id of the block (paragraph or text block) it belongs to.")
    table: str | None = Field(default=None, description="Table id when the candidate is a cell.")
    row: int | None = None
    col: int | None = None
    context: str = Field(description="Nearby text with the candidate marked, for the model.")
    capacity: Literal["short", "long", "image"] = "short"
    doubt: str | None = Field(
        default=None,
        description=(
            "Why ingest is unsure this is an answer space (a drawn frame, a dotted line on a "
            "scan, ...). A field built on a doubtful candidate is never high confidence."
        ),
    )


class TableCell(Model):
    row: int
    col: int
    text: str
    candidate: str | None = Field(default=None, description="Candidate id if the cell is empty.")


class TableInfo(Model):
    id: str = Field(description="Stable id such as 't3'.")
    location: str
    rows: int
    cols: int
    cells: list[TableCell]


class Block(Model):
    """A unit of document text with a stable id, in reading order."""

    id: str
    text: str
    page: int | None = None
    table: str | None = None


class IngestResult(Model):
    """Deterministic structure of a document, before any model is involved."""

    format: Literal["docx", "pdf"]
    page_count: int | None
    blocks: list[Block]
    candidates: list[Candidate]
    tables: list[TableInfo]
    block_paths: dict[str, str] = Field(
        description="Block id to element path (DOCX) or page:index (PDF), for insert-after anchors."
    )


# ---------------------------------------------------------------------------
# Template: fields, steps, sections
# ---------------------------------------------------------------------------


class FieldType(StrEnum):
    TEXT = "text"
    NUMBER = "number"
    TABLE = "table"
    CHOICE = "choice"
    IMAGE = "image"
    DATE = "date"
    INITIALS = "initials"


class FieldKind(StrEnum):
    MEASUREMENT = "measurement"
    CALCULATION = "calculation"
    RESPONSE = "response"
    ADMINISTRATIVE = "administrative"


class Confidence(StrEnum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class Phase(StrEnum):
    PRE_LAB = "pre_lab"
    IN_LAB = "in_lab"
    POST_LAB = "post_lab"
    REFERENCE = "reference"


class NumberSpec(Model):
    unit: str | None = None
    unit_printed: bool = Field(
        default=False,
        description="True when the manual already prints the unit next to the blank.",
    )
    decimals: int | None = None


class ChoiceOption(Model):
    key: str
    label: str
    anchor: Anchor | None = Field(
        default=None, description="Checkbox for this option, when the manual has one per option."
    )


class ChoiceSpec(Model):
    multiple: bool = False
    options: list[ChoiceOption]


class TableColumn(Model):
    key: str
    label: str
    type: Literal["text", "number"] = "number"
    unit: str | None = None
    decimals: int | None = None
    formula: str | None = Field(
        default=None,
        description="Per-row formula using other columns of the same row, "
        "e.g. '$final - $initial'.",
    )


class TableRow(Model):
    key: str
    label: str


class TableCellAnchor(Model):
    row: str
    col: str
    anchor: Anchor


class TableSpec(Model):
    columns: list[TableColumn]
    rows: list[TableRow]
    cells: list[TableCellAnchor]


class Formula(Model):
    expression: str = Field(description="Expression in the Stepwise formula language.")
    description: str = Field(description="Human-readable formula, e.g. 'mean of trials 1-3'.")


class PageCrop(Model):
    """A picture of part of a PDF page, rendered from the document when a section is published."""

    blob: str = Field(description="Blob path of the PNG.")
    width: int = Field(description="Width in pixels.")
    height: int = Field(description="Height in pixels.")


class Figure(PageCrop):
    """A picture or diagram from the manual, shown on the steps that use it (spec/Tech.md,
    Figures). PNG or JPEG."""

    id: str
    caption: str | None = Field(default=None, description="The manual's caption, verbatim.")


class SpotCrop(PageCrop):
    mark: Rect = Field(
        description="Where the answer space is inside the crop, as fractions (0 to 1) of its size."
    )


class FieldSpot(Model):
    """What the student sees when Stepwise asks "What is this?" about an unsure answer space."""

    reason: str = Field(description="Why Stepwise is unsure, in plain language.")
    context: str = Field(
        description="The text around the space with the space marked as ⟦...⟧ (Word manuals)."
    )
    crop: SpotCrop | None = Field(
        default=None, description="The page around the space (PDF manuals)."
    )
    can_hold_image: bool = Field(
        description="Whether the space can take a picture or drawing instead of text."
    )


class TemplateField(Model):
    id: str
    section_id: str
    label: str
    type: FieldType
    kind: FieldKind
    required: bool = True
    confidence: Confidence = Confidence.HIGH
    confidence_note: str | None = None
    multiline: bool = False
    help: str | None = None
    number: NumberSpec | None = None
    choice: ChoiceSpec | None = None
    table: TableSpec | None = None
    formula: Formula | None = None
    anchor: Anchor | None = None
    source: list[str] = Field(default_factory=list, description="Block ids this field comes from.")
    spot: FieldSpot | None = Field(
        default=None, description="Set when Stepwise asks the student what this space is."
    )
    backdrop: PageCrop | None = Field(
        default=None,
        description=(
            "The printed area an image is placed on (PDF), shown under the drawing pad so the "
            "student draws on the real scale or graph paper."
        ),
    )


class StepKind(StrEnum):
    ACTION = "action"  # do something, no input
    INPUT = "input"  # collect one or more fields
    WAIT = "wait"  # passive waiting time


class Step(Model):
    id: str
    section_id: str
    kind: StepKind
    title: str = Field(description="Short imperative instruction.")
    detail: str | None = Field(default=None, description="At most two short sentences.")
    safety: str | None = Field(default=None, description="Safety note from the manual, verbatim.")
    materials: list[str] = Field(
        default_factory=list,
        description="Equipment and materials the manual says this step needs, as short names.",
    )
    figure_ids: list[str] = Field(
        default_factory=list, description="Figures (Section.figures) to show on this step."
    )
    field_ids: list[str] = Field(default_factory=list)
    source: list[str] = Field(default_factory=list, description="Block ids this step comes from.")
    duration_minutes: float | None = None
    depends_on: list[str] = Field(default_factory=list)
    during_wait: str | None = Field(
        default=None,
        description="Id of an earlier wait step in the same section that this step can be done "
        "during, so the student can work while waiting (spec/Tech.md, Fastest path).",
    )


class Passage(Model):
    """Text of a manual block cited by a step or field, so the student can check the source."""

    id: str
    text: str
    page: int | None = None


class Section(Model):
    id: str
    index: int
    title: str
    phase: Phase
    summary: str
    fields: list[TemplateField]
    steps: list[Step]
    passages: list[Passage] = Field(default_factory=list)
    figures: list[Figure] = Field(default_factory=list)


class DocumentInfo(Model):
    format: Literal["docx", "pdf"]
    sha256: str
    page_count: int | None


class OutlineSection(Model):
    title: str
    phase: Phase
    start_block: str
    end_block: str
    summary: str


class Outline(Model):
    title: str
    sections: list[OutlineSection]
    context: str = Field(description="Document-wide facts later passes need (trials, units, ...).")


class LabTemplate(Model):
    schema_version: int = SCHEMA_VERSION
    document: DocumentInfo
    title: str
    outline: Outline
    sections: list[Section]


# ---------------------------------------------------------------------------
# Values entered by the student
# ---------------------------------------------------------------------------


class ImageValue(Model):
    blob: str = Field(description="Blob path of the uploaded image.")
    content_type: Literal["image/png", "image/jpeg"]
    width: int
    height: int
    strokes: str | None = Field(
        default=None,
        description="Blob path of the drawing's strokes (JSON), when it was drawn in Stepwise.",
    )


class TableValue(Model):
    cells: dict[str, dict[str, str]] = Field(description="row key -> column key -> value text.")


class ChoiceValue(Model):
    selected: list[str]


FieldValue = str | ImageValue | TableValue | ChoiceValue


# ---------------------------------------------------------------------------
# Contract between web app and engine
# ---------------------------------------------------------------------------


class Provider(StrEnum):
    ANTHROPIC = "anthropic"
    OPENAI = "openai"
    GOOGLE = "google"


class EncryptedKey(Model):
    """A student's API key, encrypted by the web app with the engine's public key.

    Hybrid encryption: a random AES-256-GCM data key encrypts the API key,
    and the data key is wrapped with RSA-OAEP-256. Only the engine can unwrap it.
    """

    alg: Literal["RSA-OAEP-256+A256GCM"] = "RSA-OAEP-256+A256GCM"
    kid: str = Field(description="Id of the key-encryption key that wrapped the data key.")
    wrapped_key: str = Field(description="Base64 RSA-OAEP-256 wrapped AES key.")
    iv: str = Field(description="Base64 12-byte GCM nonce.")
    ciphertext: str = Field(description="Base64 AES-GCM ciphertext including the 16-byte tag.")


class HostedCredentials(Model):
    mode: Literal["hosted"] = "hosted"


class ByokCredentials(Model):
    mode: Literal["byok"] = "byok"
    provider: Provider
    key: EncryptedKey


Credentials = Annotated[HostedCredentials | ByokCredentials, Field(discriminator="mode")]


class IngestJob(Model):
    """Queue message that starts or resumes processing a template."""

    job_id: str
    template_id: str
    document_blob: str
    format: Literal["docx", "pdf"]
    sha256: str
    credentials: Credentials
    attempt: int = 1


class Usage(Model):
    provider: Provider
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    cost_usd: float = 0.0


class FailureCause(StrEnum):
    DOCUMENT = "document"  # unreadable, unsupported, or too large
    PROVIDER_KEY = "provider_key"  # the student's key is invalid, out of credit, ...
    PROVIDER = "provider"  # the model provider failed or refused
    INTERNAL = "internal"


class OutlineReadyEvent(Model):
    type: Literal["outline_ready"] = "outline_ready"
    template_id: str
    title: str
    section_titles: list[str]
    page_count: int | None


class SectionPublishedEvent(Model):
    type: Literal["section_published"] = "section_published"
    template_id: str
    section: Section
    total_sections: int


class CompletedEvent(Model):
    type: Literal["completed"] = "completed"
    template_id: str
    template: LabTemplate
    usage: list[Usage]


class FailedEvent(Model):
    type: Literal["failed"] = "failed"
    template_id: str
    cause: FailureCause
    code: str
    message: str = Field(description="Plain-language message safe to show the student.")
    retryable: bool
    usage: list[Usage] = Field(default_factory=list)


EngineEvent = Annotated[
    OutlineReadyEvent | SectionPublishedEvent | CompletedEvent | FailedEvent,
    Field(discriminator="type"),
]


class EventEnvelope(Model):
    event: EngineEvent


class RenderRequest(Model):
    template: LabTemplate
    document_blob: str
    values: dict[str, FieldValue]
    output_blob: str
    output_format: Literal["docx", "pdf"]


class VerificationIssue(Model):
    field_id: str
    message: str


class RenderResponse(Model):
    ok: bool
    output_blob: str | None
    size_bytes: int | None
    issues: list[VerificationIssue]


class KeyValidationRequest(Model):
    provider: Provider
    key: EncryptedKey


class KeyValidationResponse(Model):
    ok: bool
    code: str | None = None
    message: str | None = None


class CostEstimateRequest(Model):
    provider: Provider
    document_blob: str
    format: Literal["docx", "pdf"]


class CostEstimateResponse(Model):
    provider: Provider
    model: str
    low_usd: float
    high_usd: float
    page_count: int | None


class ContractRoot(Model):
    """Root type that pulls every contract model into the exported JSON Schema."""

    template: LabTemplate
    ingest_job: IngestJob
    event: EventEnvelope
    render_request: RenderRequest
    render_response: RenderResponse
    key_validation_request: KeyValidationRequest
    key_validation_response: KeyValidationResponse
    cost_estimate_request: CostEstimateRequest
    cost_estimate_response: CostEstimateResponse
    table_value: TableValue
    choice_value: ChoiceValue
    image_value: ImageValue
