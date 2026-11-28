# ADR 0010: Students resolve unsure answer spaces, and their decisions stay in their lab

Status: accepted and built (2026-11-28)

## Context

Real manuals have spots that neither ingest nor the model can classify for certain: a frame that may be a drawing area or a decoration, a line that may be a blank or part of a figure, a cell OCR could not read.
Today the student can only press "Looks right" on a low-confidence field, and unexplained spaces become generic text inputs.
The student, looking at the page, can tell in a second what a spot is.

## Options

1. **Ask the student "What is this?" with a crop of the page, and keep the answer in their lab** (chosen).
2. **Ask, and apply the answer to the shared template** so the next student with the same manual benefits.
3. **Keep guessing** and rely on the student to notice mistakes in the filled file.

## Decision

Option 1.
Each unsure spot gets three answers (I write here; I draw or attach a picture here; not something I fill in), and the answer is stored per lab.
The shared template stays derived only from the document (Tech.md, Lab Schema), so one student's mistake can never change another student's lab.

## Consequences

- Mistakes in detection become one quick question instead of a wrong or missing answer in the submission (Mission principle 1).
- Students with the same manual each answer the same questions; whether agreed answers should improve the shared template stays an open question (Roadmap).
- Decisions are labeled data for improving detection, used only with the student's opt-in and never with their entered values (Mission principle 7).
