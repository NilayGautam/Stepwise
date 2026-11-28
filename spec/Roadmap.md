# Roadmap

Phases are ordered by dependency and risk.
The riskiest part of Stepwise is writing values back into arbitrary documents correctly, so it is proven first, before the UI is polished.
Each phase has an exit criterion; a phase is not done until it is met.

## Phase 0 - Foundations

Set up the repository and infrastructure so every later phase is built on solid ground.

- Monorepo with `apps/web`, `services/engine`, `packages/schema`, `packages/ui`, `infra/`.
- Terraform for Cloudflare (DNS on the `nilaygautam.com` subdomain, Workers, Hyperdrive, Turnstile) and Azure (Postgres, Blob Storage, Queue, Container Apps, Key Vault).
- CI with lint, type checks, unit tests, Terraform checks, and the schema drift check.
- Lab Schema v1 defined in Pydantic, JSON Schema exported, TS types generated.
- Golden corpus started: at least 15 real lab manuals (DOCX and PDF, several subjects), each hand-labeled with expected sections, fields, kinds, anchors, and formulas.
- ADR process in `spec/adr/`.

**Exit:** CI is green, a "hello world" web app is live on the subdomain talking to Postgres, the engine runs as a Container Apps Job from a queue message, and the corpus plus labels are committed.

## Phase 1 - Write-back engine (no LLM)

Prove the hardest part in isolation.

- DOCX ingest: detect candidate anchors (underscore blanks, empty table cells, content controls, form fields, checkboxes, image frames).
- PDF ingest: AcroForm fields, plus layout-based candidates for flat PDFs (lines, boxes, table cells).
- Render for every field type into DOCX and PDF, matching surrounding typography.
- Indistinguishability: no added metadata, producer strings, or properties; original file name kept.
- DOCX to PDF export via headless LibreOffice.
- Verify pass: re-extract output and confirm each value is at its anchor.
- Round-trip fidelity, indistinguishability, and visual regression tests on the full corpus, using the hand-labeled anchors.

**Exit:** every hand-labeled field in the corpus round-trips correctly, with no unintended changes to the rest of the document and no detectable Stepwise traces.

## Phase 2 - Understanding and step generation

Add the model to turn a manual into Sections, Fields, Steps, and formulas.

- `ModelGateway` interface with the Anthropic adapter (Claude Opus 5.5).
- Outline pass: section map and document-wide context.
- Per-section understanding: classify candidates, find missed fields, assign types, kinds, labels, units, constraints, and formulas.
- Per-section step generation: concise ordered steps, zero-input action steps, source citations, durations, dependencies.
- Progressive publishing: validate and publish each section in order, frozen once published; resumable retries.
- Restricted formula language and deterministic evaluator.
- Validation layer and confidence flags.
- Template deduplication by content hash, including attaching to in-flight runs.
- Per-lab token and cost tracking, global hosted spend cap and kill switch.
- Eval suite in CI: field recall and precision, anchor accuracy, formula correctness, source coverage, step concision, time to first published section.

**Exit:** field recall at or above 98% and anchor accuracy at or above 99% on the corpus, with every miss surfaced as a low-confidence flag rather than silently dropped, and the first section published within 60 seconds for a typical manual.

## Phase 3 - Student v1 launch

The full product for individual students.

### Accounts

- Sign up with email (verified) or Google, sign in, sign out, password reset.
- Delete account and all data.

### Lab Locker

- Every student gets a Lab Locker: their own space for labs and folders.
- Create, rename, and delete folders; folders can nest; labs can live in folders or at the root.
- Rearrange anything at any time: drag-and-drop on desktop and touch, plus a keyboard-accessible "Move to" menu.
- Trash with 30-day restore.
- Search across lab names, folder names, and manual titles.
- Duplicate a lab, blank or with answers.
- Lab cards show status (processing, ready, in progress, finished) and progress.

### New lab

- New Lab button in the locker or inside any folder.
- Upload a DOCX or PDF (drag-and-drop or file picker), with size and page limits shown up front.
- Free allowance shown clearly ("2 of 3 free labs left this month").
- Processing screen shows sections as they become ready; the student can start the first section right away, or leave and come back.
- Failed processing explains why and offers a free retry that resumes where it stopped.

### Bring your own key

- When the free allowance is used up, New Lab explains the options and lets the student add an API key.
- Settings page to add, test, replace, and delete a key, with a short guide for creating one at each supported provider.
- Estimated cost on the student's key shown before processing.
- Anthropic supported at launch; OpenAI and Google enabled as they pass evals.
- Clear, fixable error messages for key problems (invalid, out of credit, rate limited).

### Step runner

- Mobile-first, one step at a time, with an overview list to jump around.
- New sections appear as processing finishes them, without a reload.
- All v1 inputs: text, number with units, tables, choice and checkboxes, image upload (including phone camera), date, initials.
- Action-only steps with a simple "Done" check.
- Optional **Calculate** on fields with a formula: shows formula and inputs, student accepts or types their own value.
- "Confirm this field" flow for low-confidence fields.
- View the source passage of the manual for any step.
- Autosave on every input; leave and resume exactly where you left off, on any device.
- Room codes: open one lab on a shared lab computer with a room code and a secret question, without signing in (spec/Tech.md, Room codes).

### Finish and download

- Finish is available once processing is complete.
- Finish shows a checklist of any empty or unconfirmed fields, then renders and verifies.
- Download the filled original file under its original name.
- DOCX labs can also be downloaded as PDF.
- Re-open a finished lab, edit, and Finish again; earlier renders stay downloadable as versions.

### Platform

- Privacy policy and terms (including how student API keys are stored and used).
- Quotas, rate limits, Turnstile, spend cap.
- Observability and the upload-to-download north-star metric.

**Exit:** a closed beta of students completes real labs end-to-end and submits the Stepwise output, with no reported misplaced values and no instructor noticing a difference.

## Phase 4 - Fastest path

Make Stepwise measurably faster than reading the manual, not just tidier.

- Dependency-aware ordering: surface waiting periods and parallel work ("start the incubation now, do steps 6-8 meanwhile"), moving only steps the student has not started.
- Pre-lab vs in-lab vs post-lab grouping, so students can do pre-lab work at home.
- Time estimates per step and for the whole lab.
- Server-sent events for live processing updates instead of polling.
- Offline-tolerant runner (PWA) for labs with poor connectivity.

**Exit:** median time from upload to download drops measurably versus the Phase 3 baseline.

## Phase 5 - Paid tier and model tuning

- Paid tier on Stepwise's hosted AI with higher allowances, as an alternative to bringing a key (Stripe billing).
- Model evaluation across Claude Opus 5.5, Sonnet 5.5, and Haiku 5.5 (and per-pass mixes, such as a cheaper model for the outline) to lower hosted cost without losing quality.
- More bring-your-own-key providers as they pass evals.

## Phase 6 - Broader input coverage

- Scanned and image-only PDFs via OCR plus vision.
- Google Docs import and export.
- Smarter tables: auto-expand rows for extra trials when the manual's table is too short.
- Unit conversion and sanity checks on numeric inputs (flag a value that is off by 1000x).
- Due dates and reminders.

## Phase 6b - Pictures, drawings, and unsure spots (v3)

Specified and built 2026-11-28 (Tech.md has each design).

- [x] **"What is this?"** for unsure answer spaces: a crop of the spot (or the words around it in a Word manual) and three answers (I write here; I draw or attach a picture; not something I fill in), kept per lab (ADR 0010).
  Ingest reports its own doubts (drawn frames, outlined shapes, dotted lines on scans, scanned tables with a missing border, borderless Word text boxes, lone bordered boxes), not only the model.
  Asked on the step and, all at once, when the lab opens; answers go through the offline outbox and shape the steps, the Locker's progress, and Finish.
- [x] **Phone camera for a session:** a QR code connects a phone, without signing in, that can only send photos to that lab's image inputs and follows the computer's current step (ADR 0009).
- [x] **Drawing pad** on every image input, on the computer and the phone, drawing over the printed scale or graph paper when there is one; pictures on tilted scans now turn with the page.
- [x] **Drawing areas in Word manuals:** empty text boxes, drawing canvases, bordered boxes, and space after a "draw" prompt; text boxes with text are now read too.
- [x] **Page images only where they help:** measured, not built.
  The whole PDF is 65% of the input tokens but only 13 to 21% of a lab's cost (median 18%), because the manual is cached; below the 30% bar (Tech.md, LLM usage).

Verified with unit tests (engine and web), end-to-end runs of "What is this?", the phone camera, and the drawing pad on desktop and phone sizes, and the Word drawing areas on the real Word manuals (no new false positives).

Still open:
- The opt-in setting that lets a student's "What is this?" answers improve detection (until it exists, answers stay in the lab).
- A paid eval run to confirm prompt 2026-11-28.3 (unsure candidates shown to the model) does not regress, together with 2026-11-28.2.

**Exit:** on the real-manual corpus, every unsure spot is asked about rather than guessed, and a student on a camera-less computer can attach a photo from their phone in under 30 seconds.

## Phase 7 - Enterprise mode (universities)

Same engine, plus review, roles, policies, and distribution.

- Organizations, courses, and sections.
- Roles:
  - **Org admin** - manages the university account, billing, SSO.
  - **Professor** - owns courses and labs, publishes vetted templates, sets policies, final say on edits.
  - **TA** - edits and proposes changes to templates, reviews student questions.
  - **Student** - runs published templates for enrolled sections; enrolled labs appear in their Lab Locker.
- Template review workflow: instructors edit fields, steps, wording, order, and formulas, then publish an approved version that all enrolled students receive.
- Policies at institution, course, and lab level:
  - `calculationsAllowed`.
  - `partnerSharing`: `off` (default), `measurements` (partners share fields of kind `measurement` only, each writes their own responses), or `all`.
- Lab groups: instructors (or students, where policy allows) form partner groups for a lab; shared fields sync live between partners.
- Template versioning with audit history.
- Instructor-only notes and hints per step.
- SSO (SAML, OIDC) and LMS integration (LTI 1.3 for Canvas, Blackboard, Moodle).
- Analytics for instructors: where students get stuck, which steps take longest.
- Compliance work: FERPA alignment, data processing agreements, accessibility conformance report.

**Exit:** a pilot university course runs a full term on instructor-vetted templates.

## Decisions log

- **Free tier:** 3 newly processed manuals per account per month on hosted AI.
- **Bring your own key:** in v1, for students past their free allowance; provider-agnostic, gated by evals.
- **Paid tier:** later (Phase 5), as an alternative to bringing a key.
- **Hosted model:** Claude Opus 5.5 for now; cheaper models evaluated later.
- **Progressive processing:** in v1; sections publish in order and are frozen once published.
- **Calculations:** an opt-in option for students, computed deterministically from their own data, restrictable by Enterprise policy.
- **Output:** indistinguishable from a carefully hand-filled manual; no markers of Stepwise use.
- **Lab-partner sharing:** never for solo users; Enterprise only, controlled by the instructor's `partnerSharing` policy.
  Rationale: whether partners may share data, and which data, is a course rule Stepwise cannot know for a solo student, and a "copy my partner's answers" feature would make Stepwise a cheating tool, contradicting the guide-not-ghostwriter principle and the trust Enterprise depends on.
  Partners who upload the same manual already share the processed template automatically, so solo users lose little.
- **Due dates:** built in v2, with one reminder email the day before.
- **Live preview:** permanently out of scope.
- **Hosting:** Cloudflare for edge and web, Azure for data and document processing, on a subdomain of `nilaygautam.com`.
- **Workspace name:** Lab Locker.
- **Shared lab computers:** a per-lab room code plus the owner's secret question, chosen over phone approval of the computer (ADR 0006).
- **Photos from a phone:** a QR code connects a phone to one lab's session without signing in, for sending images only (ADR 0009).
- **Unsure answer spaces:** the student decides what a spot is, from a crop of the page; decisions stay in their lab (ADR 0010).
- **Which pages the model sees as images:** decided by a deterministic rule from ingest if at all, never by a routing model.
  Measured 2026-11-28: the images are under a fifth of a lab's cost because the manual is cached, so every page is still sent.

## Status (2026-11-28)

Phases 0 to 3 are built and run end to end locally: engine (ingest, understanding, write-back, verification), web app (accounts, Lab Locker, upload, allowance and bring-your-own-key, progressive runner, Finish and downloads, Trash, Settings, room codes), Terraform for Azure and Cloudflare, and CI.

v2, built 2026-11-28 (spec/Tech.md has each design):

- Phase 4: wait-step timers, steps to do during a wait, time left per lab, an offline-tolerant runner (outbox and service worker). Live push updates were decided against: polling only runs while processing.
- Phase 5: per-pass model settings and a model comparison; Opus 5.5 stays for both passes (Tech.md, LLM usage).
- Phase 6: scanned PDFs through OCR and image-based answer spaces, Word tables that grow for extra trials, outlier warnings for slipped decimals or units, due dates with a reminder email.
- Room codes gained phone approval as a second way onto a shared computer.

Evals: every detected answer space became a real field on all four corpus manuals (including the scanned one), every lab wrote back and verified, first steps in 7 to 11 seconds, $0.16 to $0.28 per lab on Opus 5.5.

Not built yet:

- Paid tier (Phase 5): needs pricing and a Stripe account.
- More bring-your-own-key providers (Phase 5): need their own adapters, keys, and evals.
- Google Docs import and export (Phase 6).

Remaining before the closed beta:

- Real-manual corpus started 2026-11-28: 21 labs from 9 public course manuals (physics, chemistry, biology; digital PDF, Word, a 1914 scan, and scans made from a digital lab).
  Detection fixes from it: graph paper, scans with an invisible OCR layer, shaded cells, heading rules, figure lines, sliver cells, off-page drawings.
  Model run on 7 of them: every answer space covered, write-back verified apart from sample answers too long for tiny blanks, $0.36 to $1.13 per lab.
- Fixed the same day from the real corpus: tilted scans (read straightened, written back at their tilt), dotted fill-in lines and faint broken tables on old scans, drawing worksheets (scales become drawing areas; axes, heading rules and outline edges are not blanks), and answer spaces under questions in exported documents.
- Prompt 2026-11-28.2 keeps a data table in the same section as the procedure that fills it, so measurement steps carry the table; not yet measured on the real corpus with the model.
- Still open: charts printed in a manual can still produce a stray answer area, and a data table separated from its procedure by other sections still cannot link to it.
- Grow the golden corpus to at least 15 real, permission-cleared manuals with hand labels (Phase 0 exit); the course's own manual is the best first one.
- First `terraform apply` and deploy to `stepwise.nilaygautam.com`.

## Open questions

- **Template sharing between students:** templates are shared automatically by content hash; should students also be able to share corrections to a template before Enterprise exists?
  This now includes "What is this?" decisions: should a spot that several students independently mark the same way be fixed in the shared template?
- **Paid tier contents:** which features beyond higher allowances justify paying?
