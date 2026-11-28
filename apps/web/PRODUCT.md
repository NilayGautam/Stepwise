# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

University students in lab courses (chemistry, biology, physics, engineering) whose course hands them a long lab manual as a DOCX or PDF.
They use Stepwise in three scenes: at home on a laptop before lab, at the lab bench on a phone or a laptop, and on a shared lab computer they do not own and may not want to sign in on.
At the bench their hands may be gloved or busy, the room is brightly lit, and attention is split between the experiment and the screen.
Their job is to get through the lab and hand in a complete, correctly filled manual in the least time.

Later audience (Enterprise mode, not built): professors and TAs who vet and publish templates for their sections.

## Product Purpose

Stepwise reads the whole manual, finds every place it expects an answer, and turns it into the shortest ordered list of steps, some collecting inputs and some pure actions.
On Finish it writes every answer back into the original file at the exact spot it belongs, so the submission is the course's own manual, filled in.
Success is a student finishing faster than with the manual alone, with zero missing or misplaced answers, and an instructor who cannot tell the file from a carefully hand-filled one.

## Positioning

The output is the original document, not a new report: the course changes nothing, and the file carries no trace of Stepwise.
Stepwise guides and places answers; it never writes graded answers or invents data.
The only computation is an opt-in, deterministic Calculate that shows its formula and the student's own inputs.

## Operating Context

- Upload a DOCX or PDF, watch sections become ready one by one, and start the first section before the rest is done.
- The step runner: one step at a time, typed inputs (number with units, tables, choices and checkboxes, photo, date, initials, text), action-only steps with a Done check, a source passage for every step, low-confidence fields to confirm.
- Finish shows a checklist of empty or unconfirmed fields, renders, verifies, and downloads the filled original under its original name (DOCX labs also as PDF); finished labs can be reopened and finished again.
- The Lab Locker: the student's own space of labs and nestable folders, rearranged by drag and drop or a Move to menu, with search, duplicate, and a 30-day Trash.
- Room codes (being added): a student creates a unique room code and a secret question for a lab, then joins that one lab from any computer, such as a shared lab machine, without signing in.
- Free allowance of 3 newly processed labs a month, then bring your own Anthropic API key (stored encrypted); a paid tier comes later.

## Capabilities and Constraints

- Hosted at a subdomain of nilaygautam.com on Cloudflare Workers, with Azure for storage and document processing.
- Next.js App Router, React 19, Tailwind v4; light and dark themes, set explicitly or following the system.
- No live preview of the filled document, ever.
- No due dates and no lab-partner sharing in v1; partner sharing is Enterprise-only.
- Processing takes seconds to a minute; the first section is usually ready in under 15 seconds.

## Brand Commitments

- The product is named Stepwise.
  Everything else about the current look, including the logo, copy, and the name Lab Locker, may change.

## Evidence on Hand

- Measured results from the first eval on three synthetic manuals (2026-11-27): every answer space found, every filled file verified, first steps ready in 7 to 11 seconds, $0.11 to $0.21 per lab.
- Synthetic fixture manuals in `fixtures/manuals/` (acid-base titration DOCX, enzyme kinetics fillable PDF, pendulum flat PDF).
- No real users, testimonials, university partners, or usage numbers yet; none may be invented.

## Product Principles

1. The submission must be correct; when unsure where an answer goes, ask the student instead of guessing.
2. The filled file looks exactly like a carefully hand-filled manual.
3. Never lose what matters from the manual: safety and grading details survive, and every step links to its source.
4. Shortest time to done.
5. A guide, not a ghostwriter.
   Calculations are the one exception: opt-in, computed deterministically from the student's own data, always showing the formula.
6. Student data is private by default: manuals and answers are never used to train models and never shared with other users without explicit consent (spec/Mission.md, principle 7).

## Accessibility & Inclusion

- The runner must work one-handed on a phone, with large targets, under bright light, and with gloves.
- Full keyboard operation of the Locker, including a keyboard alternative to drag and drop.
- Respect reduced motion.
