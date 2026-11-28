# ADR 0004: Fillable PDF fields are filled, not flattened

Status: accepted (2026-11-27). Supersedes the "flatten them" wording first written in spec/Tech.md.

## Context

The spec first said fillable PDF fields would be flattened "so they look written, not form-filled".
But a student who fills a fillable PDF in Acrobat or Preview leaves the fields as fields, and some courses read form values programmatically.

## Decision

Stepwise fills AcroForm fields as form values with generated appearances, exactly like a PDF editor, and does not flatten them.
Flat PDFs are written as page content in a standard font matched to the surrounding text.

## Consequences

The output matches what a careful student would produce (Mission, principle 2), and form-reading graders keep working.
