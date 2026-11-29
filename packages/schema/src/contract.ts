/* eslint-disable */
/**
 * GENERATED FILE. Do not edit by hand.
 * Source: services/engine/src/stepwise_engine/schema.py
 * Regenerate: pnpm schema (after `stepwise-engine export-schema`).
 */

/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Provider".
 */
export type Provider = "anthropic" | "openai" | "google";
export type Confidence = "high" | "medium" | "low";
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "FieldKind".
 */
export type FieldKind = "measurement" | "calculation" | "response" | "administrative";
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "FieldType".
 */
export type FieldType = "text" | "number" | "table" | "choice" | "image" | "date" | "initials";
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Phase".
 */
export type Phase = "pre_lab" | "in_lab" | "post_lab" | "reference";
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "StepKind".
 */
export type StepKind = "action" | "input" | "wait";
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "FailureCause".
 */
export type FailureCause = "document" | "provider_key" | "provider" | "internal";
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Confidence".
 */
export type Confidence1 = "high" | "medium" | "low";

/**
 * Root type that pulls every contract model into the exported JSON Schema.
 */
export interface ContractRoot {
  choice_value: ChoiceValue;
  cost_estimate_request: CostEstimateRequest;
  cost_estimate_response: CostEstimateResponse;
  event: EventEnvelope;
  image_value: ImageValue;
  ingest_job: IngestJob;
  key_validation_request: KeyValidationRequest;
  key_validation_response: KeyValidationResponse;
  render_request: RenderRequest;
  render_response: RenderResponse;
  table_value: TableValue;
  template: LabTemplate;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "ChoiceValue".
 */
export interface ChoiceValue {
  selected: string[];
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "CostEstimateRequest".
 */
export interface CostEstimateRequest {
  document_blob: string;
  format: "docx" | "pdf";
  provider: Provider;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "CostEstimateResponse".
 */
export interface CostEstimateResponse {
  high_usd: number;
  low_usd: number;
  model: string;
  page_count: number | null;
  provider: Provider;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "EventEnvelope".
 */
export interface EventEnvelope {
  event: OutlineReadyEvent | SectionPublishedEvent | CompletedEvent | FailedEvent;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "OutlineReadyEvent".
 */
export interface OutlineReadyEvent {
  page_count: number | null;
  section_titles: string[];
  template_id: string;
  title: string;
  type: "outline_ready";
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "SectionPublishedEvent".
 */
export interface SectionPublishedEvent {
  section: Section;
  template_id: string;
  total_sections: number;
  type: "section_published";
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Section".
 */
export interface Section {
  fields: TemplateField[];
  figures: Figure[];
  id: string;
  index: number;
  passages: Passage[];
  phase: Phase;
  steps: Step[];
  summary: string;
  title: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "TemplateField".
 */
export interface TemplateField {
  anchor:
    | (
        | DocxSpanAnchor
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
        | PdfCheckboxAnchor
      )
    | null;
  /**
   * The printed area an image is placed on (PDF), shown under the drawing pad so the student draws on the real scale or graph paper.
   */
  backdrop: PageCrop | null;
  choice: ChoiceSpec | null;
  confidence: Confidence;
  confidence_note: string | null;
  formula: Formula | null;
  help: string | null;
  id: string;
  kind: FieldKind;
  label: string;
  multiline: boolean;
  number: NumberSpec | null;
  required: boolean;
  section_id: string;
  /**
   * Block ids this field comes from.
   */
  source: string[];
  /**
   * Set when Stepwise asks the student what this space is.
   */
  spot: FieldSpot | null;
  table: TableSpec | null;
  type: FieldType;
}
/**
 * A character range inside a paragraph, usually a run of underscores.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxSpanAnchor".
 */
export interface DocxSpanAnchor {
  /**
   * Element path of the paragraph inside the document body.
   */
  block: string;
  /**
   * End character offset (exclusive).
   */
  end: number;
  kind: "docx_span";
  /**
   * Start character offset within the paragraph text model.
   */
  start: number;
}
/**
 * An empty paragraph that the value is written into.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxParagraphAnchor".
 */
export interface DocxParagraphAnchor {
  block: string;
  kind: "docx_paragraph";
}
/**
 * Consecutive paragraphs that consist only of underscores (a multi-line answer area).
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxLinesAnchor".
 */
export interface DocxLinesAnchor {
  blocks: string[];
  kind: "docx_lines";
}
/**
 * A new paragraph inserted after a question that has no answer space.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxInsertAfterAnchor".
 */
export interface DocxInsertAfterAnchor {
  block: string;
  kind: "docx_insert_after";
}
/**
 * An empty table cell.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxCellAnchor".
 */
export interface DocxCellAnchor {
  col: number;
  kind: "docx_cell";
  row: number;
  /**
   * Element path of the table.
   */
  table: string;
}
/**
 * A checkbox glyph inside a paragraph, or a checkbox content control.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxCheckboxAnchor".
 */
export interface DocxCheckboxAnchor {
  block: string;
  kind: "docx_checkbox";
  /**
   * Character offset of the glyph within the paragraph text.
   */
  offset: number;
}
/**
 * A plain-text content control (w:sdt).
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxContentControlAnchor".
 */
export interface DocxContentControlAnchor {
  kind: "docx_sdt";
  /**
   * Element path of the w:sdt element.
   */
  path: string;
}
/**
 * An empty text box, written into like a small page of its own.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxTextBoxAnchor".
 */
export interface DocxTextBoxAnchor {
  kind: "docx_textbox";
  /**
   * Element path of the w:txbxContent. When Word also stored an old-style (VML) copy of the box, this is the modern (DrawingML) one, and the copy is dropped on write.
   */
  path: string;
}
/**
 * An empty drawing canvas, replaced by the student's picture.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxCanvasAnchor".
 */
export interface DocxCanvasAnchor {
  kind: "docx_canvas";
  /**
   * Element path of the w:drawing that holds the canvas.
   */
  path: string;
}
/**
 * Consecutive empty paragraphs that together leave room for a drawing or a long answer.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocxAreaAnchor".
 */
export interface DocxAreaAnchor {
  /**
   * Element paths of the paragraphs, in order.
   */
  blocks: string[];
  kind: "docx_area";
}
/**
 * An AcroForm field widget.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "PdfWidgetAnchor".
 */
export interface PdfWidgetAnchor {
  kind: "pdf_widget";
  name: string;
  /**
   * Export value that marks a checkbox or radio as selected.
   */
  on_state: string | null;
  page: number;
  widget_type: "text" | "checkbox" | "radio" | "choice";
}
/**
 * A region of a flat PDF page where text or an image is written.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "PdfRegionAnchor".
 */
export interface PdfRegionAnchor {
  /**
   * For answer lines: the y coordinate of each line, so text sits on them.
   */
  baselines: number[];
  kind: "pdf_region";
  page: number;
  rect: Rect;
  /**
   * Tilt of a scanned page in degrees. When not zero, rect and baselines are on the page straightened about its center, and writes are rotated back by this angle.
   */
  skew: number;
}
/**
 * A PDF rectangle in PDF points, origin top-left (PyMuPDF convention).
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Rect".
 */
export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
/**
 * A drawn or glyph checkbox on a flat PDF page.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "PdfCheckboxAnchor".
 */
export interface PdfCheckboxAnchor {
  kind: "pdf_checkbox";
  page: number;
  rect: Rect;
  /**
   * Tilt of a scanned page, as for pdf_region.
   */
  skew: number;
}
/**
 * A picture of part of a PDF page, rendered from the document when a section is published.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "PageCrop".
 */
export interface PageCrop {
  /**
   * Blob path of the PNG.
   */
  blob: string;
  /**
   * Height in pixels.
   */
  height: number;
  /**
   * Width in pixels.
   */
  width: number;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "ChoiceSpec".
 */
export interface ChoiceSpec {
  multiple: boolean;
  options: ChoiceOption[];
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "ChoiceOption".
 */
export interface ChoiceOption {
  /**
   * Checkbox for this option, when the manual has one per option.
   */
  anchor:
    | (
        | DocxSpanAnchor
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
        | PdfCheckboxAnchor
      )
    | null;
  key: string;
  label: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Formula".
 */
export interface Formula {
  /**
   * Human-readable formula, e.g. 'mean of trials 1-3'.
   */
  description: string;
  /**
   * Expression in the Stepwise formula language.
   */
  expression: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "NumberSpec".
 */
export interface NumberSpec {
  decimals: number | null;
  unit: string | null;
  /**
   * True when the manual already prints the unit next to the blank.
   */
  unit_printed: boolean;
}
/**
 * What the student sees when Stepwise asks "What is this?" about an unsure answer space.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "FieldSpot".
 */
export interface FieldSpot {
  /**
   * Whether the space can take a picture or drawing instead of text.
   */
  can_hold_image: boolean;
  /**
   * The text around the space with the space marked as ⟦...⟧ (Word manuals).
   */
  context: string;
  /**
   * The page around the space (PDF manuals).
   */
  crop: SpotCrop | null;
  /**
   * Why Stepwise is unsure, in plain language.
   */
  reason: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "SpotCrop".
 */
export interface SpotCrop {
  /**
   * Blob path of the PNG.
   */
  blob: string;
  /**
   * Height in pixels.
   */
  height: number;
  mark: Rect1;
  /**
   * Width in pixels.
   */
  width: number;
}
/**
 * A PDF rectangle in PDF points, origin top-left (PyMuPDF convention).
 */
export interface Rect1 {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "TableSpec".
 */
export interface TableSpec {
  cells: TableCellAnchor[];
  columns: TableColumn[];
  rows: TableRow[];
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "TableCellAnchor".
 */
export interface TableCellAnchor {
  anchor:
    | DocxSpanAnchor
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
    | PdfCheckboxAnchor;
  col: string;
  row: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "TableColumn".
 */
export interface TableColumn {
  decimals: number | null;
  /**
   * Per-row formula using other columns of the same row, e.g. '$final - $initial'.
   */
  formula: string | null;
  key: string;
  label: string;
  type: "text" | "number";
  unit: string | null;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "TableRow".
 */
export interface TableRow {
  key: string;
  label: string;
}
/**
 * A picture or diagram from the manual, shown on the steps that use it (spec/Tech.md,
 * Figures). PNG or JPEG.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Figure".
 */
export interface Figure {
  /**
   * Blob path of the PNG.
   */
  blob: string;
  /**
   * The manual's caption, verbatim.
   */
  caption: string | null;
  /**
   * Height in pixels.
   */
  height: number;
  id: string;
  /**
   * Width in pixels.
   */
  width: number;
}
/**
 * Text of a manual block cited by a step or field, so the student can check the source.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Passage".
 */
export interface Passage {
  id: string;
  page: number | null;
  text: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Step".
 */
export interface Step {
  depends_on: string[];
  /**
   * At most two short sentences.
   */
  detail: string | null;
  duration_minutes: number | null;
  /**
   * Id of an earlier wait step in the same section that this step can be done during, so the student can work while waiting (spec/Tech.md, Fastest path).
   */
  during_wait: string | null;
  field_ids: string[];
  /**
   * Figures (Section.figures) to show on this step.
   */
  figure_ids: string[];
  id: string;
  kind: StepKind;
  /**
   * Equipment and materials the manual says this step needs, as short names.
   */
  materials: string[];
  /**
   * Safety note from the manual, verbatim.
   */
  safety: string | null;
  section_id: string;
  /**
   * Block ids this step comes from.
   */
  source: string[];
  /**
   * Short imperative instruction.
   */
  title: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "CompletedEvent".
 */
export interface CompletedEvent {
  template: LabTemplate;
  template_id: string;
  type: "completed";
  usage: Usage[];
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "LabTemplate".
 */
export interface LabTemplate {
  document: DocumentInfo;
  outline: Outline;
  schema_version: number;
  sections: Section[];
  title: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "DocumentInfo".
 */
export interface DocumentInfo {
  format: "docx" | "pdf";
  page_count: number | null;
  sha256: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Outline".
 */
export interface Outline {
  /**
   * Document-wide facts later passes need (trials, units, ...).
   */
  context: string;
  sections: OutlineSection[];
  title: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "OutlineSection".
 */
export interface OutlineSection {
  end_block: string;
  phase: Phase;
  start_block: string;
  summary: string;
  title: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "Usage".
 */
export interface Usage {
  cache_read_tokens: number;
  cache_write_tokens: number;
  cost_usd: number;
  input_tokens: number;
  model: string;
  output_tokens: number;
  provider: Provider;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "FailedEvent".
 */
export interface FailedEvent {
  cause: FailureCause;
  code: string;
  /**
   * Plain-language message safe to show the student.
   */
  message: string;
  retryable: boolean;
  template_id: string;
  type: "failed";
  usage: Usage[];
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "ImageValue".
 */
export interface ImageValue {
  /**
   * Blob path of the uploaded image.
   */
  blob: string;
  content_type: "image/png" | "image/jpeg";
  height: number;
  /**
   * Blob path of the drawing's strokes (JSON), when it was drawn in Stepwise.
   */
  strokes: string | null;
  width: number;
}
/**
 * Queue message that starts or resumes processing a template.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "IngestJob".
 */
export interface IngestJob {
  attempt: number;
  credentials: HostedCredentials | ByokCredentials;
  document_blob: string;
  format: "docx" | "pdf";
  job_id: string;
  sha256: string;
  template_id: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "HostedCredentials".
 */
export interface HostedCredentials {
  mode: "hosted";
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "ByokCredentials".
 */
export interface ByokCredentials {
  key: EncryptedKey;
  mode: "byok";
  provider: Provider;
}
/**
 * A student's API key, encrypted by the web app with the engine's public key.
 *
 * Hybrid encryption: a random AES-256-GCM data key encrypts the API key,
 * and the data key is wrapped with RSA-OAEP-256. Only the engine can unwrap it.
 *
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "EncryptedKey".
 */
export interface EncryptedKey {
  alg: "RSA-OAEP-256+A256GCM";
  /**
   * Base64 AES-GCM ciphertext including the 16-byte tag.
   */
  ciphertext: string;
  /**
   * Base64 12-byte GCM nonce.
   */
  iv: string;
  /**
   * Id of the key-encryption key that wrapped the data key.
   */
  kid: string;
  /**
   * Base64 RSA-OAEP-256 wrapped AES key.
   */
  wrapped_key: string;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "KeyValidationRequest".
 */
export interface KeyValidationRequest {
  key: EncryptedKey;
  provider: Provider;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "KeyValidationResponse".
 */
export interface KeyValidationResponse {
  code: string | null;
  message: string | null;
  ok: boolean;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "RenderRequest".
 */
export interface RenderRequest {
  document_blob: string;
  output_blob: string;
  output_format: "docx" | "pdf";
  template: LabTemplate;
  values: {
    [k: string]: string | ImageValue | TableValue | ChoiceValue;
  };
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "TableValue".
 */
export interface TableValue {
  /**
   * row key -> column key -> value text.
   */
  cells: {
    [k: string]: {
      [k: string]: string;
    };
  };
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "RenderResponse".
 */
export interface RenderResponse {
  issues: VerificationIssue[];
  ok: boolean;
  output_blob: string | null;
  size_bytes: number | null;
}
/**
 * This interface was referenced by `ContractRoot`'s JSON-Schema
 * via the `definition` "VerificationIssue".
 */
export interface VerificationIssue {
  field_id: string;
  message: string;
}
