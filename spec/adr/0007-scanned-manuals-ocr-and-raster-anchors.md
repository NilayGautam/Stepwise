# ADR 0007: Scanned manuals use OCR for words and the page image for answer spaces

Status: accepted (2026-11-28)

## Context

Some courses hand out scans of a printed manual: each page is one image, with no text or drawn lines to read.
ADR 0001 requires answer locations to come from deterministic ingest, never from the model.

## Options

1. Ask the model (vision) to point at the answer spaces.
   Rejected: it breaks ADR 0001; coordinates from a model are not reproducible or verifiable.
2. OCR the words, and find the answer spaces in the page image (chosen).
3. Keep rejecting scans.

## Decision

Option 2.
Tesseract supplies words with positions, and each table cell is read separately inside its borders.
The page image, rendered at 150 dpi, supplies long horizontal and vertical strokes, grouped into ruled grids (tables, single-cell boxes), small outlined squares (checkboxes), and loose lines (blanks and answer lines).
These become ordinary candidates, so the rest of the pipeline, including the model's view and the write-back, is unchanged.
The model also receives the page images, as for every PDF.

## Consequences

- Scanned manuals work with the same guarantees as typed ones: deterministic anchors and verified write-back.
- The engine image and CI need Tesseract (English data).
- Tilted scans (up to 5 degrees, typical of phone scans) are measured and read on a straightened copy of the page.
  Anchors keep the tilt (`skew`), and answers are written back rotated by it, so they sit on the scan's own lines.
- Real old scans needed more than clean ones (added 2026-11-28 from the real-manual corpus):
  - Pages with an invisible OCR text layer, as scanner apps and library scans produce, are read as scans.
  - The ink threshold follows the paper on non-white paper, so faint hand-ruled lines count.
  - Tables are rules that touch each other; rules broken at crossings are joined, a spanning header becomes a merged cell, and a ruled grid with no words is a drawing.
  - Dashed and dotted fill-in lines are found as broken runs with clear paper above and below.
  - A cell with ink that OCR cannot read (often a lone digit) is not offered as empty.
- OCR text is used only for understanding; the filled file keeps the original images and gains only the student's answers.
