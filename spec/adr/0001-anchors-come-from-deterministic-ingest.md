# ADR 0001: Answer locations come from deterministic ingest, never from the model

Status: accepted (2026-11-27)

## Context

The worst failure Stepwise can have is an answer written in the wrong place (Mission, principle 1).
A model that reads a manual can describe where answers go, but coordinates or XML paths it invents cannot be trusted.

## Decision

Code, not the model, finds every place a manual leaves room for an answer ("candidates"): underscore blanks, answer lines, empty table cells, empty paragraphs after questions, checkboxes, content controls, form fields, empty boxes, and empty space under questions.
Each candidate carries an exact anchor (a DOCX element path and character range, a PDF form field, or a PDF rectangle and baselines).
The model only chooses among candidate ids (plus, for DOCX, "insert after this question paragraph"), and code validates every choice.
Anything the model leaves unexplained after repair attempts becomes a low-confidence field the student confirms; nothing is dropped.

## Consequences

- Write-back correctness is testable without a model: the round-trip suite fills every candidate in the corpus and verifies each value at its anchor.
- Detection quality bounds understanding quality, so new layouts are handled by improving ingest and adding them to the corpus.
- Known v1 gaps: DOCX headers, footers, and text boxes; legacy DOCX form fields; scanned PDFs.
