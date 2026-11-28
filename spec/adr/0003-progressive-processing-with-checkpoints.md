# ADR 0003: Progressive processing with frozen, checkpointed sections

Status: accepted (2026-11-27)

## Context

Students should start working before the whole manual is processed (Tech, Progressive processing).
Their answers must never be orphaned by later processing or by retries.

## Decision

The engine outlines the manual, then processes sections in document order.
Each section is validated, written to a checkpoint in Blob Storage, and published to the web app, which stores it with insert-only semantics.
A retry reloads published sections and continues from the first unpublished one; field and step ids of published sections never change.
Finish is disabled until processing completes.

## Consequences

- First steps appear quickly and retries are cheap (they only pay for unfinished sections).
- A later section cannot change an earlier one, so cross-section references only point backwards, which matches how manuals are written (data before analysis).
