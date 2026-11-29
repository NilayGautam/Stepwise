# Tech

This document defines the architecture, stack, hosting, costs, and engineering standards for Stepwise.
Decisions favor quality, robustness, and long-term maintainability over development speed.

## Architecture at a glance

Stepwise is served at a subdomain of `nilaygautam.com` (for example `stepwise.nilaygautam.com`).
Cloudflare runs the edge and the web app.
Azure runs data and heavy document processing.

```
                         Cloudflare
  Browser  ----------->  DNS + WAF + Turnstile
     |                   Web app (Next.js on Workers via OpenNext)
     |                        |            |               |
     |  SAS upload/download   | Hyperdrive | enqueue job   | signed webhook (job done)
     v                        v            v               ^
                           Azure
  Blob Storage  <----  PostgreSQL     Storage Queue        |
  (manuals, renders)   Flexible       |                    |
        ^                             v                    |
        |                     Container Apps Job  ---------+
        +-------------------  Document Engine (Python): ingest
        +-------------------  Container App: render (Finish)
```

Two deployable codebases, one repository:

- **Web app** (TypeScript, Cloudflare Workers): UI, auth, API, database access, quotas.
  It owns all persistent state.
- **Document Engine** (Python, Azure Container Apps): turns files into structured data and back.
  It never writes to the database.
  It reads and writes files in Blob Storage and reports results to the web app through signed webhooks.

Why two languages: the best libraries for precise DOCX and PDF manipulation are in Python (python-docx, lxml, PyMuPDF).
Write-back fidelity is principle #1, so the engine uses the strongest tools for it.
Everything user-facing stays in TypeScript.
The contract between them is a typed, versioned schema, so the split costs little.

## Core data model

### Lab Locker (user-facing organization)

| Concept | Description |
| --- | --- |
| **User** | A student account. |
| **Lab Locker** | Each user's personal space. The root of their folders and labs. |
| **Folder** | Optional grouping (a class, a lab course, a semester). Folders can nest. Labs can live in a folder or at the root of the locker. |
| **Lab** | One student's work on one manual: name, location in the locker, status, entered values, progress, and render history. |
| **Room** | An optional room code and secret question on one lab, so its owner can open that lab on another computer without signing in. |
| **Phone camera link** | (v3) A phone connected to one lab's session by QR code, without signing in, that can only send images to that lab's image inputs. |
| **Spot decision** | (v3) The student's answer to "What is this?" for one unsure answer space in their lab. Stored per lab; never changes the shared template. |

- Users can create, rename, nest, move, and reorder folders and labs at any time, by drag-and-drop or with a keyboard-accessible "Move to" menu.
- Ordering uses fractional index keys, so a move updates one row, never a whole list.
- Deleting moves items to **Trash**, restorable for 30 days, then purged (including files).
- **Duplicate** creates a new Lab from the same manual, either blank or with the answers copied.
- **Search** covers lab names, folder names, and manual titles (Postgres full-text search).

### Lab lifecycle

`processing` -> `ready` -> `in_progress` -> `finished`

- `processing`: the manual is being ingested and understood, section by section.
  As soon as the first section is published, the student can start working on it while later sections are still processing (see [Progressive processing](#progressive-processing)).
  Finish is disabled until processing completes.
- `ready` / `in_progress`: the student works through steps. Every value autosaves; leaving and returning resumes at the last unfinished step.
- `finished`: the student clicked Finish, the render passed verification, and a download is available.
  The student can **re-open** a finished lab, edit answers, and Finish again.
  Every Finish creates a new immutable Render; earlier versions remain downloadable.
- `failed`: processing failed; the student sees why and can retry in the same mode (a failed run never uses a free lab; a manual counts once, while a run of it is under way or done).
  Uploading the same manual again reopens its failed or unstarted lab instead of adding a copy.

### Room codes

Students often work on shared lab computers they don't want to sign in on.
A room lets them open one lab there with a room code and the answer to their own secret question.

- The owner opens a room from the lab: they write a secret question and its answer, and get an 8-character code such as `K7QM-X4P9` (from 30 characters with no look-alikes; about 6.6 x 10^11 codes).
- Anyone at `/join` enters the code, sees the question, and types the answer.
  The right answer opens that one lab on that computer: the step runner and Finish with downloads.
  It never opens the Locker, other labs, Settings, the API key, renaming, deleting, duplicating, processing, or the room's own settings.
- Answers are compared ignoring case and extra spaces, and stored only as an scrypt hash (the same hashing as passwords).
  The answer can't appear in the question.
- 5 wrong answers in a row lock the room until the owner changes the question; code lookups and wrong answers are also rate-limited per IP (30 per 15 minutes).
- A joined computer gets a browser-session cookie holding a random token (only its SHA-256 hash is stored).
  The visit ends when the browser closes, after 12 hours, when the student taps "Done on this computer", or when the owner signs that computer out.
- A room lasts 30 days from when it is created or changed.
  Changing the question, answer, or code signs out every joined computer; closing the room deletes it.
- Trashing the lab closes access through its room immediately.
- **Phone approval (v2), the second way in.**
  On `/join` the computer can instead show a 6-character code and a QR code for `/approve?code=...`.
  The owner opens Approve a computer on their signed-in phone, enters the code, sees which browser is asking, and picks the lab.
  The computer then gets the same one-lab session as a room-code visit, without any secret typed on it.
  A pairing lives 10 minutes, works once, and is held by a per-pairing cookie on the computer; lookups are rate-limited per user and requests per IP.
  Phone-approved computers don't depend on a room: changing the room's secret signs out only computers that joined with the code, while closing the room signs out every computer using the lab.
- **Leaving a shared computer.**
  "Done on this computer" (and signing out) refuse while answers are still waiting to be sent, then delete everything Stepwise kept in that browser: cached pages, the outbox, and timers.
- Decision: [ADR 0006](adr/0006-room-codes-for-shared-computers.md).

### Reading a step at the bench

- **Step kinds are visible.**
  Under each step's title a line says what it asks for: "Write down 2 answers" in ballpoint blue for steps that collect answers, "Wait", or "Nothing to write down"; steps that collect answers also carry a blue pen in the step list.
- **Equipment and materials (`Step.materials`).**
  The model lists the equipment and materials the manual names for a step, as short names with sizes and amounts, on the step where they are first gathered or used (prompt 2026-11-29.1); the engine trims and de-duplicates them.
  The runner shows them as a "You'll need" checklist whose ticks stay on the device.
  Templates prepared earlier have none.
- **Answers a step only uses.**
  When a step lists a field collected in an earlier section (a calculation's measurements), the runner shows it under "Uses your earlier answers" with the student's answer and a link back to the step that collects it, instead of a second input.
  A field listed again in its own section (a "repeat for trials 2 and 3" step) is still collected there.

### Figures

- Pictures and diagrams from the manual show only on the steps that need them (`Section.figures`, `Step.figure_ids`); finding them needs no model (`pipeline/figures.py`).
- A PDF figure is an embedded picture (not one covering the page, which is a scan) or a vector drawing with curves (straight strokes alone are tables, answer frames or rules), at least 48 pt on each side, merged when pieces touch, and never an answer space.
  A Word figure is a PNG or JPEG picture in a paragraph.
  An uncaptioned figure under 100 pt is skipped as a likely logo.
- The caption is the nearby paragraph that starts "Figure N" (or "Fig. N").
- A figure goes on a step when the step names it ("see Figure 1.2"), or when the figure pass picks it.
  The figure pass is a small call of its own (`figures_model`, Haiku by default; `LlmFigurePicks`), made only for a section that has figures no step names, because the section schema is at the structured-output grammar limit.
  It gets the section's finished steps and each figure's caption and the text it follows, since the model cannot see the picture, and picks one only when the student must look at it to do the step: setup, which part is which, where to read a scale, what a result should look like.
  Every other figure stays in the manual, because the point is to save the student time.
  If the call fails, the section goes out without figures rather than failing the lab.
  At most two per step.
- Rendered once when the section is published (PDF regions as PNGs; Word pictures as they are) and shown as a small thumbnail with its caption in Tinos; tapping opens it full size in a dialog.
- Scanned manuals have no figures yet.

### Fastest path (v2)

- **Wait steps** carry their waiting time.
  A wait step shows a timer the student starts; it survives moving between steps and reloads (stored per lab in the browser), stays visible as a bar while the student works elsewhere, and chimes, vibrates and sends a system notification (if allowed) when time is up.
- **Work during a wait.**
  A step may name an earlier wait step in its section that it can be done during (`during_wait`).
  The model sets it only when the manual makes clear the work is independent; the engine drops references that don't point back at an earlier wait with a duration.
  The timer lists these steps under "While you wait".
- **No time estimates.**
  Model-estimated step durations were never accurate enough to trust, so Stepwise shows no "time left" and no per-step estimate.
  Only a wait step shows its time, because that number is the manual's own.
  The model doesn't estimate durations at all: it gives `wait_minutes` for passive waiting only, and the engine derives each step's kind (input when it has fields, wait when it has a waiting time, otherwise action).

### Offline-tolerant runner (v2)

- Every change (answers, steps marked done, confirmations) is written to an outbox in the browser's storage before it is sent, keeping only the latest change per item, versioned so a late reply never erases a newer edit.
- Network failures leave changes in the outbox ("Offline, saved on this device") and they are resent on reconnect, every 15 seconds while any wait, and on the next visit; a refusal from the server (for example, the lab was finished elsewhere) drops the change and says why.
- A service worker keeps visited lab pages and their data loadable with no connection (network first, the last copy as fallback) and caches build assets.
  It registers only for owners in production builds, never for a computer that joined through a room or phone approval, and its cache is deleted on sign-out.
- Live updates while processing stay on polling (every 2.5 seconds, only while a manual is processing); a held connection per student isn't worth it on Workers.
- Decision: [ADR 0008](adr/0008-offline-outbox-and-service-worker.md).

### Number checks and growing tables (v2)

- In a table, a number about 8x or more away from the median of its column (at least three values) is flagged as a likely decimal-point or unit slip, with the factor ("About 100x bigger than your other trials").
  It is a warning only; the student's value is kept.
- A Word table can take extra rows (up to 20) for more trials than the manual printed.
  Each new row is a copy of the table's last input row, inserted right after it, with its text cleared; a numbered label column continues ("3" becomes "4", "Trial 3" becomes "Trial 4").
  The rows are inserted after every other answer location is resolved, so nothing else shifts, and each written cell is verified like any other.
  A PDF's table is printed, so it can't grow.

### Due dates (v2)

- A lab can have a due date and time, set from its menu in the Locker, stored with the student's time zone.
- Locker cards show it relative to now ("Due tomorrow, 9:00 AM", "Overdue"), in pink within three days.
- With "Email me a reminder the day before" on (the default), one email goes out when the lab is due within 24 hours and isn't finished.
  A Worker cron calls the reminders route every 30 minutes with the cron secret; each lab is claimed before sending so overlapping runs can't double-send, and a new due date earns a new reminder.

### Scanned manuals (v2)

- A page with almost no text that is mostly one image is treated as scanned.
- Its words and their positions come from Tesseract OCR; table cells are read one at a time, cropped inside their borders.
- Its answer spaces come from the page image (pdf/raster.py): long dark horizontal and vertical strokes are grouped into ruled grids (tables, and single-cell boxes), small outlined squares become checkboxes, and the remaining horizontal strokes become blanks and answer lines.
  These feed the same candidate pipeline as typed PDFs, so anchors stay deterministic (ADR 0001).
- Characters OCR reads inside grids, checkboxes and answer lines are dropped, since those are lines misread as letters.
- Pages with an invisible OCR text layer count as scanned; tilted pages are read straightened and written back at their tilt.
- On every PDF, a line is a blank only if it shows on the rendered page and has clear room above it.
  Lines under or around a heading, figure lines, a graph's axes, and the edges of drawn outlines are not blanks; an empty outline (such as a spectrum scale) is one drawing area.
  Graph paper is one drawing area, gray cells are not inputs, and empty space under a question counts only where there is no picture or drawing.
- The model also sees the page images, so it can read the scan directly.
- Answers are written as real text in the region and verified; the OCR text is used only for understanding and is never added to the file.
- Decision: [ADR 0007](adr/0007-scanned-manuals-ocr-and-raster-anchors.md).

### "What is this?" for unsure answer spaces (v3)

When Stepwise is not sure about an answer space, it shows the student that spot of the manual and asks, instead of guessing (Mission principle 1).

- **Which spots are asked about.**
  Every field the model marks medium or low confidence, which includes:
  - answer spaces the model could not explain (the "Check this answer space in the manual" fields);
  - answer spaces the deterministic ingest itself is unsure of.
    Ingest attaches a plain-language reason to each borderline candidate (`doubt`), shown to the student as is.
    PDF: a frame found by its drawn edges, an outlined shape (a rounded frame or scale), a dotted line on a scan, and the empty cells of a scanned table with part of its border missing.
    Word: an empty text box with no border or fill, and a bordered box or frame with no question before it.
    The model sees the reason too, and a field built on a doubtful candidate is never published as high confidence.
- **What the student sees.**
  - PDF: a crop of the page around the spot (the full width less 36 pt margins, and 60 pt of context above and below), with the spot under a pink highlighter mark (pink is for double-checks, DESIGN.md).
    Crops are rendered by the engine when the section is published and stored with the template (`FieldSpot.crop`), since they depend only on the document.
  - DOCX: the surrounding paragraph, the question before an empty answer area, or the table's header row and the cell's row, quoted in the manual's typeface with the space marked.
  - One question, "What is this?", with the reason and these answers:
    - **I write here.** The field is confirmed (the existing confirm flow).
      Where Stepwise guessed a picture, the field becomes a written answer.
    - **I draw or attach a picture here.** The field becomes an image input.
      Offered only when the space can hold a picture (a box, an answer area, a table cell, a lined area, or a paragraph); an inline blank inside a sentence only offers the other two.
    - **Not something I fill in** (part of a figure, a printed table, decoration).
      The field is hidden, its steps drop it (an input step left with no fields disappears), and nothing is written there on Finish.
- **When it is asked.**
  - On the step where the spot is used, in place of the pink "Looks right" note.
  - When a lab with unsure spots opens: "Stepwise wasn't sure about 3 spaces in this manual. Check them now? About 30 seconds.", with Check now and Later (Later lasts for the browser tab's session).
    Check now goes through them one at a time, each with **Not sure**, which leaves the spot flagged.
    A wrong guess about a diagram can change the steps, so early is better, but it never blocks working.
  - Finish lists spots still unanswered and can continue anyway, like empty answers.
- **Changing an answer.** The field's menu changes the answer or asks again, and hidden spots are listed under "Hidden answer spaces" in the step list, where Restore asks again.
- **Where decisions live.** In a per-lab `spot_decision` record (lab, field, decision, time), sent through the offline outbox like answers.
  The shared template is never changed by one student's decisions (see Lab Schema); the decisions are applied on top of it wherever the lab is shown, saved, counted in the Lab Locker, or rendered.
  An earlier typed answer to a space that became a picture stays saved but is not written.
  Duplicating a lab with answers copies its decisions.
  Whether agreed decisions should ever improve the shared template is an open question (Roadmap).
- **Improving detection.** Decisions are labeled examples of what ingest gets wrong.
  They will be used for evaluation only when the student opts in (a setting, off by default), and then only as the answer, the candidate's kind and geometry, and the page crop, never the student's values (Mission principle 7).
  The setting is not built yet; until it is, decisions are not used outside the student's lab.
- Templates processed before v3 have no spots and keep the "Looks right" note.
- Decision: [ADR 0010](adr/0010-spot-decisions-stay-per-lab.md).

### Phone camera for a session (v3)

Lab computers rarely have a camera, and graphs and sketches are usually drawn on paper.
A phone can join one lab's session by QR code, without signing in, and send photos straight into the lab's image inputs.

- **Connecting.** Any computer working on a lab (signed in, or joined by room code or phone approval) can choose "Use my phone's camera" on an image input.
  It shows a QR code for `/cam/<token>` (and a "Copy the link instead" for a phone that can't scan); the student scans it with any phone.
  The token is 32 random bytes, only its SHA-256 hash is stored, and it is tied to that lab and that computer's session (the sign-in session, or the room session).
  The first phone to open it claims it with an httpOnly browser-session cookie; scanning again from another phone moves the link to that phone and ends the first, which stays ended even after a reload.
  Creating a new link from the same computer ends its earlier one.
- **What the phone can do.** See the lab's name, the labels of the image inputs on the step the computer is on (after the lab's "What is this?" answers), and its own uploads, and upload images to that lab's image inputs.
  Nothing else: no answers, no other fields, no manual, no Locker, no account.
  The page is `noindex`, sends no referrer (so the token never leaks), and is never cached.
- **How the phone follows along.** The computer already saves which step it is on; the phone checks every 2 seconds while its page is visible and every 15 seconds while hidden.
  This keeps the decision to poll rather than push (Roadmap, Phase 4).
  The computer checks every 2 seconds while it is on a step with an image input or showing the QR code, and every 30 seconds otherwise while a phone is connected.
- **Phone screens.**
  - Connected, waiting: "Connected to Lab 2: Pendulum. When a step needs a picture, it shows up here."
  - Image step: "Photo for: Graph of volume vs mass", one large **Take photo** button, plus **Choose from library** and **Draw instead** (the drawing pad; **Edit drawing** for a drawing this phone made).
  - After sending: a thumbnail, **Replace**, and "Sent to your computer".
  - Lab finished: "This lab is finished".
  - Ended: "This phone is no longer connected", with no way back except a new QR code.
- **On the computer.**
  - A small "Phone connected" status in the runner header, next to the save status, in ink with a phone icon (no banner, no color fill, per DESIGN.md).
    Its menu has **Connect a different phone** and **Disconnect phone**.
  - On an image step, the input says "Take it on your phone", keeps its normal upload and draw buttons, and shows the photo as soon as it arrives, captioned "From your phone", with a short notice.
- **Images.** The phone uses the same path as computer uploads: the browser downsizes to at most 2000 px and re-encodes as JPEG or PNG (which drops location and camera metadata), then uploads directly to Blob Storage with a short-lived write-only SAS URL.
  Uploads are limited to 60 per hour per link (a drawing's strokes file doesn't count), new links to 30 per lab per hour, and the phone's requests per IP address.
- **When it ends.** Every request checks the link and ends it when the computer's session is gone (Done on this computer, sign-out, the 12-hour room limit, a closed room), the lab is trashed, the computer tapped Disconnect phone or made a new link, another phone took over, or after 2 hours without activity from the phone.
  Nothing is cached on the phone.
- **Offline.** If the computer is offline, the phone's photo still reaches Stepwise and appears on the computer when it reconnects.
- Decision: [ADR 0009](adr/0009-phone-camera-links.md).

### Drawing pad and drawing areas (v3)

Some manuals ask the student to draw: a spectrum, a free-body diagram, a sketch of what they saw.

- **Drawing pad.** Every image input offers **Draw** next to upload and photo, on the computer and on a connected phone.
  - Tools: pen, straight line, eraser, three line sizes, undo and redo (Ctrl or Cmd+Z, Shift+Ctrl or Cmd+Z), clear (which can be undone), and a palette (black, red, orange, yellow, green, blue, violet) for spectra and colored diagrams.
    Finger, stylus (with pressure), and mouse all work; the page doesn't scroll while drawing.
    Closing with unsaved strokes asks first.
  - On a PDF, an image field's printed area (a scale, graph paper, or frame) is rendered as its backdrop when the section is published (`TemplateField.backdrop`), and the pad shows it under the canvas, so the student draws on the real scale.
    Only the student's strokes are saved, as a transparent PNG with the area's proportions, which the engine lays exactly over the printed area on Finish.
    On a tilted scan the picture is turned with the page, as written answers are.
  - Without a backdrop (Word manuals, or a picture space with nothing printed in it) the drawing is saved on white at 4:3 and placed as a normal picture.
  - Stored as a PNG plus a versioned strokes file (normalized coordinates), so a drawing can be reopened and edited.
  - Drawing is not keyboard-accessible, so upload always stays available beside it (WCAG 2.2 AA).
- **Drawing areas in Word manuals.** Ingest also offers as answer spaces:
  - empty text boxes (`docx_textbox`; a picture space when at least an inch each way), read once even though Word stores each box twice;
  - empty drawing canvases (`docx_canvas`), which a picture replaces at the same size and position;
  - closed bordered boxes and frames made of empty paragraphs (`docx_area` or `docx_paragraph`), including borders set by a style;
  - a run of empty lines after a prompt that asks to draw, sketch, plot, diagram, or graph (`docx_area`); a picture goes in the first line and takes the place of the lines it covers.
  Text boxes that contain text are now read as part of their paragraph, and blanks inside them are found like any other.

### Lab Schema (engine-level)

| Concept | Description |
| --- | --- |
| **Document** | An uploaded file (DOCX or PDF), stored immutably, identified by SHA-256 content hash. |
| **Lab Template** | The parsed, structured version of one Document: its sections, fields, steps, and anchors. Deduplicated by content hash, so many students uploading the same manual share one template and processing runs once. A template is derived only from the document itself; one student's confirmations and answers never change the shared template. This is also the unit Enterprise instructors will vet. |
| **Section** | A contiguous part of the manual (for example pre-lab, procedure, data, analysis). The unit of progressive processing. |
| **Field** | One input the manual expects. Has a type, a kind, constraints, an optional formula, and an **anchor**. |
| **Anchor** | The exact location where a Field's value is written back. DOCX: paragraph/run/table-cell path or content-control id. PDF: AcroForm field name, or page + bounding box for flat PDFs. |
| **Step** | An ordered, concise instruction. References zero or more Fields. Links to the source passage(s) in the manual. Optional duration and dependencies. |
| **Render** | A filled-in output file produced from a Template + a Lab's values. Immutable and reproducible. |

### Field types (all in v1)

- `text` (short and long answer)
- `number` (with optional unit, precision, and range)
- `table` (rows x columns grid, each cell typed; supports repeated trials)
- `choice` (single or multiple choice, checkboxes)
- `image` (photo, graph, screenshot, or a drawing made in Stepwise; placed into a box in the document)
- `date` and `initials` (common in lab manuals for safety sign-off)

### Field kinds

Every Field is also tagged with what it represents: `measurement` (observed data), `calculation` (derived by formula), `response` (the student's own written answer or analysis), or `administrative` (name, date, section, sign-off).
v1 uses kinds for UI hints only.
They exist now so that Enterprise policies (calculations, partner data sharing) can target the right fields later without re-processing every template.

### Calculations

- During understanding, the AI may attach a **formula** to a Field when the manual defines it (for example, "average of trials 1-3", "percent error").
  The formula is expressed in a small, restricted expression language that references other Field ids.
  The AI never produces the computed value.
- In the step runner, a calculable field shows a **Calculate** action.
  Stepwise evaluates the formula deterministically from the student's own entered values, shows the formula and the inputs used, and fills the field only when the student accepts.
  The student can always type their own value instead.
- Every Lab carries a `calculationsAllowed` policy (default `true` for individual students).
  In Enterprise mode, an institution, course, or individual lab can set it to `false`, which hides the Calculate action.

### Decision records

Decisions are recorded in [`adr/`](adr/README.md): deterministic anchors, student key encryption, progressive-processing checkpoints, PDF form fields, the development stand-in for the model, room codes, scanned manuals, the offline outbox, and (v3) phone camera links and per-lab spot decisions.

### Schema rules

- The Lab Schema is defined once in Python with Pydantic v2 and exported as JSON Schema.
  TypeScript types are generated from it.
  Nobody hand-writes the same type twice.
- The schema is versioned (`schemaVersion`).
  Stored templates are migrated forward, never silently reinterpreted.

## Pipeline

1. **Upload.** The browser uploads directly to Blob Storage with a short-lived, write-only SAS URL.
   The web app records the Document and computes the content hash.
   If a template already exists for that hash, the Lab is `ready` immediately and no quota is used.
   If the same hash is already being processed for someone else, the new Lab attaches to that run instead of starting another one, and no quota is used.
   Otherwise the web app picks how the manual will be processed: on Stepwise's hosted AI if the student has free allowance left, else on the student's own API key; with neither, the student is asked to add a key before processing starts.
2. **Enqueue.** The web app puts an ingest job on an Azure Storage Queue.
   A Container Apps Job (scaled by KEDA from the queue, scale-to-zero) picks it up.
3. **Ingest (deterministic).** The engine extracts structure without an LLM:
   - DOCX: walk the OOXML with python-docx and lxml; detect blanks (underscore runs, empty table cells, content controls, form fields, checkbox glyphs, empty image frames, empty text boxes, drawing canvases, bordered boxes, and drawing areas after a "draw" prompt).
   - PDF: use PyMuPDF; read AcroForm fields when present; otherwise extract text with positions, lines, rectangles, and tables to find candidate input regions.
   Output: candidate anchors (each with a `doubt` reason when ingest is unsure) plus the document text with stable location ids, and rendered page images.
4. **Outline (LLM).** One fast pass over the full manual (text plus page images) produces the section map and the document-wide context every later pass needs: number of trials, units in use, recurring tables, naming of samples.
5. **Understand, section by section (LLM).** For each section, in document order, the model gets the full manual (cached), the outline, the section's candidate anchors, and everything already published from earlier sections.
   It returns structured output for that section:
   - which candidates are real Fields, their types, kinds, labels, units, constraints, and formulas;
   - any Fields the deterministic pass missed, mapped to concrete anchors;
   - the section's ordered Steps, each with source references, field references, waiting times for wait steps, and dependencies.
6. **Validate and publish each section.** Deterministic checks run before a section is shown to anyone:
   every anchor exists in the document, no Field reuses an anchor already claimed by a published section, every Field in the section is reachable from a Step, every Step cites a real source passage, every formula parses.
   Low-confidence Fields are flagged for the student to confirm instead of being dropped or guessed (through ["What is this?"](#what-is-this-for-unsure-answer-spaces-v3), with a crop of the spot).
   The engine writes the section to Blob Storage and calls the web app's signed webhook; the web app persists it and the student's runner picks it up.
7. **Complete.** After the last section, whole-template checks run (every formula references Fields that exist, no orphan candidates left unexplained), and the Lab leaves `processing`.
8. **Run.** The student works through Steps in the app, starting as soon as the first section is published.
   Values autosave per field.
9. **Finish.** The web app calls the render endpoint on the engine's Container App.
   The engine writes each value into its anchor in a copy of the original file:
   - DOCX: edit runs in place, inheriting surrounding formatting; fill table cells; insert images sized to their frame; tick checkbox glyphs or content controls.
   - PDF: fill AcroForm fields when present, as form values with generated appearances, exactly as a PDF editor would (not flattened; see [ADR 0004](adr/0004-pdf-form-fields-stay-form-fields.md)); otherwise write text and images inside the anchor's bounding box, in a standard font matched to the surrounding text's family and size, sitting on answer lines where there are lines.
     An answer too long for its space is reported to the student instead of being squeezed below a readable size.
   - Document properties, file name, and metadata stay as in the original, apart from the normal modified time.
     No Stepwise producer strings or custom properties are added.
10. **Verify.** The engine re-extracts the output and confirms every value appears at its anchor.
   A render that fails verification is never offered as a download.
11. **Download.** The student downloads the filled file under its original file name, via a short-lived read-only SAS URL.
    DOCX labs can also be downloaded as PDF (converted with headless LibreOffice in the engine, with metric-compatible fonts installed so layout matches Word).

### Progressive processing

Students can start working before the whole manual is processed.
Rules that keep this safe:

- **Published means frozen.**
  Once a section is published, its Fields, Field ids, anchors, and Steps never change during that processing run.
  Later passes receive published sections as fixed context and can only add new sections after them.
  A student's entered values are therefore never orphaned or moved.
- **Sections publish in document order.**
  The runner never shows a gap, and pre-lab material (usually first) is ready first.
- **Cross-section dependencies degrade gracefully.**
  A Calculate action whose formula references a Field in a section not yet published stays disabled with a short "waiting for the rest of the manual" note.
- **Finish waits for completion.**
  Finish is disabled while the Lab is `processing`, so a render always covers every Field.
- **Failures resume, not restart.**
  If processing fails mid-way, published sections and the student's values stay.
  A retry continues from the first unpublished section with the published ones as fixed context.
  Quota counts each manual once, when one of its hosted runs is under way or done, so a failure followed by a retry uses at most one free lab.
- **Ordering optimizations respect what the student has seen.**
  Any later step reordering (for example surfacing parallel work, Phase 4) only moves steps the student has not started, and tells them when it does.
- **Transport.**
  The runner subscribes to the Lab's processing status (polling with backoff in v1; server-sent events later) and appends new sections as they arrive.

Cost impact: per-section passes reuse the cached manual, so the extra cost over a single pass is small (estimated under 20% more per lab).

## Stack

### Monorepo

- **pnpm workspaces + Turborepo** for the TypeScript side.
- **uv** for the Python side.
- Layout:
  ```
  apps/web            Next.js app (Cloudflare Workers)
  services/engine     Python Document Engine (Azure Container Apps)
  packages/schema     generated TS types from the Lab Schema JSON Schema
  packages/ui         shared UI components
  infra/              Terraform for Cloudflare and Azure
  spec/               this constitution
  fixtures/manuals    golden corpus of real lab manuals for tests
  ```

### Web app

| Concern | Choice |
| --- | --- |
| Framework | Next.js (latest stable, App Router, React Server Components, Server Actions) |
| Runtime | Cloudflare Workers via the OpenNext Cloudflare adapter |
| Language | TypeScript, `strict` mode, no `any` |
| Styling | Tailwind CSS v4 + shadcn/ui (Radix primitives) for accessible components |
| Drag and drop | dnd-kit (pointer, touch, and keyboard support) |
| Forms and validation | React Hook Form + Zod |
| Data fetching | TanStack Query for client-side state, autosave, and optimistic locker moves |
| ORM and migrations | Drizzle ORM + drizzle-kit, connecting through Cloudflare Hyperdrive |
| Auth | Better Auth (email + password with verification, Google sign-in; its organization plugin covers Enterprise roles later) |
| Email | Resend for transactional email (verification, password reset); a database "dev mailbox" locally |
| Bot protection | Cloudflare Turnstile on sign-up and upload |

### Document Engine

| Concern | Choice |
| --- | --- |
| Language | Python 3.13 |
| Framework | FastAPI + Pydantic v2 |
| DOCX | python-docx + lxml for direct OOXML access |
| PDF | PyMuPDF (text, layout, AcroForm, overlays, page rendering for vision) |
| DOCX to PDF | Headless LibreOffice with metric-compatible fonts (Carlito, Caladea, Liberation) |
| Expression evaluation | A restricted, sandboxed expression evaluator for formulas (no `eval`) |
| LLM access | Provider-agnostic `ModelGateway` interface (see below) |

### Infrastructure

| Concern | Choice |
| --- | --- |
| DNS, CDN, WAF | Cloudflare (subdomain of `nilaygautam.com`) |
| Web hosting | Cloudflare Workers (Paid plan, for bundle size and CPU limits Next.js needs) |
| Database | Azure Database for PostgreSQL Flexible Server, reached from Workers through Hyperdrive (connection pooling, TLS) |
| File storage | Azure Blob Storage (private containers, SAS URLs only) |
| Job queue | Azure Storage Queue (same storage account) |
| Ingest workers | Azure Container Apps Job, event-driven from the queue, scale to zero |
| Render service | Azure Container App, scale to zero, internal auth via signed requests |
| Container registry | GitHub Container Registry |
| Secrets | Azure Key Vault (engine, via managed identity) and Workers secrets (web) |
| Infrastructure as code | Terraform (Cloudflare and AzureRM providers), applied from CI |

### LLM usage

- **Provider-agnostic from day one.**
  The engine talks to models only through a `ModelGateway` interface with one adapter per provider, each built on that provider's official SDK.
  The interface covers: send a long document with page images, request structured output against a JSON Schema, stream, and report token usage.
- **Hosted AI (free allowance):** Claude Opus 5.5 (`claude-opus-5-5`) on Stepwise's own key.
  Each pass has its own model setting (`STEPWISE_OUTLINE_MODEL`, `STEPWISE_SECTION_MODEL`), and `scripts/eval.py --outline-model --section-model` compares combinations.
  Eval of 2026-11-28 on the four corpus manuals: every combination covered every answer space and verified, but quality differed.
  Opus for both passes records each reading at the moment it is taken and keeps every safety note.
  A Sonnet 5.5 outline splits Procedure and Data into separate sections, so readings get recorded twice (about 40% cheaper, worse path).
  Sonnet 5.5 sections move recording after the procedure; Haiku 5.5 dropped a procedure instruction ("add 3 drops of indicator"), which breaks principle 3.
  Decision: Opus 5.5 for both passes; re-run the comparison on the real corpus before changing.
- **Bring your own key (v1):** once a student has used their 3 hosted labs for the month, they can add their own key.
  - Supported providers are defined by an allowlist of (provider, model) pairs, and a pair is enabled only after it passes the same eval suite as the hosted model.
    Anthropic is required for launch; OpenAI and Google adapters ship in v1 if they pass the evals, otherwise right after.
  - Stepwise chooses the model for each provider from the allowlist; students pick a provider, not a model, so they cannot select one that breaks fidelity.
  - Before processing, the student sees an estimated cost for that manual on their key.
  - Keys are encrypted at rest with envelope encryption (data key per user, wrapped by a Key Vault key), validated with a minimal test call on save, never logged or returned to the browser, and decrypted only inside the engine at call time.
  - Students can replace or delete their key at any time.
  - Provider errors (invalid key, no credit, rate limit) are shown in plain language with how to fix them; a failure caused by the student's key never consumes hosted allowance.
  - When Stepwise's own hosted key fails (expired, revoked, out of credit), the engine reports a retryable provider failure (`hosted_unavailable`), never a student key problem, and logs it as an error for the operator; the key is replaced with `infra/scripts/set-hosted-key.sh`.
- Structured outputs validated against the Lab Schema.
  No free-text parsing of model responses.
- Streaming for long manuals so requests do not time out.
- Prompt caching on the stable system prompt and the document content, since one manual is processed in several passes.
- Server-side refusal fallbacks enabled on the Anthropic adapter.
- **Page images only where they help (v3, measured; not built).**
  Every pass sends the whole PDF (each page as text and as an image) plus Stepwise's text view; Word manuals are sent as text only.
  A deterministic rule from ingest could send a page's image only when it is scanned, has pictures or drawings, or holds a table or drawing area; it would be decided by ingest, never by a model, since routing by a small model adds a judgment that can silently drop content (Haiku 5.5 already dropped a procedure step in evals).
  The rule was to be built only if the images are at least 30% of a lab's cost.
  Measured on 19 real-corpus PDFs with the free token counting (`scripts/measure_page_images.py`, 2026-11-28): the PDF is 65% of the input tokens, but because the manual is cached once and read cheaply on every later pass, it is only 13 to 21% of a lab's measured cost (median 18%, 7 labs with recorded costs); output dominates.
  So the rule is not built; re-measure when models, prices, or the caching change.
- All prompts live in version control next to the eval suite.
  A prompt or model change ships only if evals do not regress.
- Student content is never used for training.

### Quotas and abuse protection

- Free tier: 3 newly processed manuals per account per calendar month on hosted AI.
  Re-using an existing template, attaching to an in-flight run, retries, and re-renders are free.
  Labs processed on the student's own key do not count.
- Upload limits: 25 MB and 100 pages per manual.
- A global monthly hosted-AI spend cap with an alert at 50% and a kill switch at 100% that pauses new hosted processing (existing labs and bring-your-own-key processing keep working).
- Email verification and Turnstile before the first upload.
- Per-user rate limits on uploads and Finish.

### Observability

- OpenTelemetry tracing across web app, queue, and engine.
- Sentry for errors in both codebases.
- PostHog for product analytics (time from upload to download is the north-star metric).
- Per-lab AI token usage and cost recorded for every processing run.
- Structured JSON logs; no student document content in logs.

## Cost estimate

Estimates as of November 2026, for the expected load of about 5 new labs per month.
AI prices are Anthropic list prices; infrastructure prices are approximate and should be checked before launch.

### AI cost per lab

Assumptions for a typical 25-page manual: about 50k input tokens (text plus page images), an outline pass plus one pass per section with the document cached between them, and about 30k-35k output tokens including reasoning.
The same numbers are what a student pays on their own key with that provider.

| Model | Price (input / output per 1M tokens) | Cost per lab | 5 labs per month |
| --- | --- | --- | --- |
| Claude Opus 5.5 (default) | $4 / $20 | about $0.60 - $1.20 | about $3 - $6 |
| Claude Sonnet 5.5 | $2 / $10 | about $0.30 - $0.60 | about $1.50 - $3 |
| Claude Haiku 5.5 | $0.10 / $0.50 | about $0.02 - $0.05 | under $0.25 |

Measured on 2026-11-27 with Claude Opus 5.5 (prompt version 2026-11-27.2) on the three corpus manuals: first steps ready in 7 to 11 seconds, every lab fully prepared in 24 to 63 seconds.
Re-measured on 2026-11-28 (prompt version 2026-11-28.1) with cache writes priced correctly at the 1-hour rate (2x input; earlier runs used the 5-minute rate): $0.16 to $0.28 per lab on the one-page corpus manuals.
Measured the same day on seven real course labs (4 to 10 pages, physics, chemistry and biology, one scanned, one Word): $0.36 to $1.13 per lab, $0.73 on average, first steps in 17 to 31 seconds, fully prepared in 55 to 213 seconds.
Real labs land inside the estimate above, not under it: plan allowances on about $0.75 per lab.

Render, re-render, download, and PDF conversion use no AI.
Shared templates mean a manual processed once costs nothing for the next student who uploads it.

### Infrastructure per month

| Service | Expected cost |
| --- | --- |
| Cloudflare DNS, WAF, Turnstile, Hyperdrive | $0 |
| Cloudflare Workers Paid | about $5 |
| Azure Container Apps (Job + App, scale to zero) | about $0 (within the monthly free grant) |
| Azure Blob Storage + Queue (a few GB) | under $0.50 |
| Azure Database for PostgreSQL Flexible (B1ms) | $0 for 12 months on an Azure free or student account, then about $15 - $20 |
| Key Vault | under $0.10 |
| GitHub Container Registry, Sentry, PostHog | $0 (free tiers) |

**Total: roughly $8 - $11 per month in year one, about $25 - $30 per month after**, most of which is the AI model and, after year one, Postgres.
If Postgres cost matters after year one, Neon's free tier is a drop-in replacement, since the app reaches the database only through Hyperdrive and Drizzle.

## Engineering standards

### Quality gates (CI on every PR, GitHub Actions)

- TypeScript: `tsc --noEmit`, ESLint (typescript-eslint, strict), Prettier.
- Python: Ruff (lint + format), Pyright in strict mode.
- Unit tests: Vitest (TS), pytest (Python).
- E2E tests: Playwright covering sign-up, locker organization, upload, starting during processing, running out of allowance and adding a key, run, resume, finish, and download of real fixture manuals.
- Schema drift check: generated TS types must match the committed JSON Schema.
- Terraform `fmt` and `validate`, plus `plan` on PRs that touch `infra/`.
- No merging with failing, skipped, or flaky tests.
  A flaky test is a bug and gets fixed, not retried.

### Testing strategy

- **Golden corpus.** `fixtures/manuals` holds real, permission-cleared lab manuals across subjects and formats, each with a hand-labeled expected Lab Schema.
- **Real-manual corpus.** Single labs cut from public course manuals (several are not licensed for redistribution) live outside the repository, in `.local/corpus/labs`.
  `scripts/eval.py --manuals <folder> --dump <folder>` runs the full pipeline on them and saves each template and the manual filled with sample answers for inspection.
  Every page pattern that was misread there gets a miniature reproduction in `tests/test_pdf_ingest.py`.
- **Round-trip fidelity tests.** For each fixture: ingest, fill every field with sample values, render, re-extract, and assert each value is at its anchor and the rest of the document is unchanged (text diff plus visual diff of rendered pages).
- **Indistinguishability tests.** Rendered files are checked for any added metadata, producer strings, custom properties, tracked changes, or font substitutions.
- **Progressive processing tests.** Simulate failures after each section and assert that published sections, Field ids, and entered values survive, that retries resume from the right section, and that Finish stays disabled until completion.
- **Calculation tests.** Formula parsing and evaluation are unit-tested, including units, rounding, and invalid input.
- **LLM evals.** Field recall and precision, anchor accuracy, formula correctness, step coverage of source passages, and step concision, scored against the corpus.
  Evals run in CI on prompt or model changes, per provider adapter.
- **Visual regression.** Rendered pages of filled documents are compared as images to catch layout breakage.

### Security and privacy

- Uploads are virus-scanned and type-checked by content, not extension.
  Macros in DOCX files are stripped and never executed.
- Per-user authorization on every Folder, Lab, Document, and Render.
  A computer that joined a room acts for the lab's owner on that one lab only (see [Room codes](#room-codes)).
  A phone camera link (v3) can only upload images to one lab's image inputs (see [Phone camera for a session](#phone-camera-for-a-session-v3)).
- Blob containers are private; access is only through short-lived, narrowly scoped SAS URLs.
- Webhooks between engine and web app are HMAC-signed with timestamps to prevent replay.
- Users can delete their data and their account; deletion cascades to storage.
- Secrets only in Key Vault and Workers secrets, never in the repository.
- Student API keys follow the bring-your-own-key rules in [LLM usage](#llm-usage); the web app stores only ciphertext and can never read a key back.

### Conventions

- Conventional Commits.
- Every non-trivial decision that changes this document is recorded as an ADR in `spec/adr/`.
- Accessibility: WCAG 2.2 AA for all student-facing UI.
- Mobile-first step runner, since students use phones at the lab bench.

## Known limitations

- DOCX headers, footers, and legacy form fields are not scanned for answer spaces.
- Multi-column PDF layouts are read in block order, which can misorder text in unusual layouts.
- Student-entered numbers are written exactly as typed; there is no unit conversion (only the outlier warning).
- Scanned pages are straightened when tilted by up to 5 degrees; a page tilted further, or photographed at an angle (keystoned), can miss lines.
  OCR reads English only.
- Only Word tables can grow; a PDF table keeps its printed rows.

## Out of scope for now

- Paid tier and billing.
- Lab-partner sharing (Enterprise only, policy-controlled; see Roadmap).
- Live preview of the filled document (a permanent non-goal).
- Handwritten manuals.
- Google Docs import and export.
- Real-time collaboration between lab partners.
- Native mobile apps (the web app is a responsive PWA).
