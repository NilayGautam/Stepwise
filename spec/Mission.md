# Mission

## One-liner

Stepwise turns a long, verbose lab manual into the shortest path to a finished, correctly filled-in submission.

## The problem

Lab manuals are written to teach and to cover every case, not to be executed.
A student opening a 30-page manual has to read everything to find the 12 places where they actually need to do something or write something down.
Blanks, tables, and questions are scattered across pages, mixed with background theory, safety notes, and instructor boilerplate.
Students waste lab time re-reading, miss required inputs, put answers in the wrong spot, and submit incomplete reports.

## What Stepwise does

1. A student signs up and organizes their **Lab Locker**: their personal space, with folders for classes or lab courses if they want them, rearranged any time.
2. They click **New Lab** and upload their lab manual (DOCX or PDF).
3. Stepwise reads the whole manual and finds every place the manual expects an input: blanks, answer lines, data tables, checkboxes, multiple choice, image, graph, or drawing areas, and free-response questions.
   Where it is not sure whether a spot is an input, it shows the student that spot and asks.
4. Stepwise produces an ordered list of concise, actionable steps.
   Some steps collect one or more inputs.
   Some steps have no input at all and are pure actions ("Calibrate the scale", "Let the solution sit for 10 minutes").
5. The student works through the steps, entering each value into a purpose-built input (number with units, table grid, photo upload, drawing pad, checkbox, text).
   On a computer without a camera, they scan a QR code with their phone and take the photo there, without signing in.
   They can leave at any time and pick up exactly where they left off, on any device.
   On a shared lab computer they don't want to sign in on, they open the lab with a **room code** and the answer to their own secret question.
6. When they click **Finish**, Stepwise writes every input back into the original manual at the exact spot it belongs, preserving the original layout and formatting.
7. They click **Download** and submit the filled-in original file.
   The submission is the legacy lab manual itself, so instructors need to change nothing.

## Who it is for

- **Now: individual students** in lab-based courses (chemistry, biology, physics, engineering) who receive lab manuals as DOCX or PDF files.
- **Later: universities (Enterprise mode).**
  Professors, TAs, and course admins use the same engine to review, correct, and publish a vetted step-by-step version of each lab for their sections, and to set policies such as whether calculations are allowed.
  See [Roadmap.md](Roadmap.md).

## Principles

These principles are the constitution.
When a product or technical decision is unclear, resolve it with these, in this order.

1. **The submission must be correct.**
   An input placed in the wrong spot, dropped, or mangled is the worst failure Stepwise can have.
   Fidelity of the filled-in document beats every other goal, including speed and polish.
   When Stepwise is not confident where an input goes, or whether a spot is an input at all, it shows the student that spot and asks, instead of guessing silently.

2. **The submission looks exactly like a carefully hand-filled manual.**
   No watermarks, no Stepwise branding, no Stepwise metadata, no tracked changes, no tell-tale fonts.
   Values match the surrounding document's typography, and the file keeps its original name and properties.

3. **Never lose information from the manual.**
   Condensing is the product, but anything that matters for safety, grading, or correctness must survive.
   Every step links back to the exact passage of the manual it came from, so the student can always check the source.

4. **Shortest time to done.**
   Steps are short, imperative, and in the order that finishes the lab fastest.
   Where the manual allows it, Stepwise surfaces waiting time and parallel work ("Start the 20-minute incubation now, then do steps 6-8 while you wait").

5. **Stepwise is a guide, not a ghostwriter.**
   Stepwise structures the work and places the student's answers.
   It never fabricates measurements, invents experimental data, or writes graded answers on the student's behalf.
   The one exception is **calculations**: when the manual defines a value by formula (an average, a percent error, a concentration), the student may choose to have Stepwise compute it from their own entered data.
   Calculations are always opt-in, always show the formula and inputs, are computed deterministically (never by the AI doing arithmetic), and can be disabled by an institution's policy in Enterprise mode.

6. **The original document stays the source of truth.**
   Stepwise never asks instructors to change their manuals or adopt a new format.

7. **Student data is private by default.**
   Uploaded manuals and entered data belong to the student.
   They are never used to train models and never shared with other users without explicit consent.

8. **One engine, many modes.**
   The individual product and Enterprise mode share the same parsing, step generation, and write-back engine.
   Enterprise adds review, roles, policies, and distribution on top; it never forks the core.

## Business model

- **Free tier (v1):** Stepwise processes up to 3 new manuals per month per account on its own hosted AI.
- **Bring your own key (v1):** once the free allowance is used up, students can add an API key from a supported AI provider and keep processing, unlimited, at their own cost.
  The engine is provider-agnostic from day one.
- **Paid tier (later):** students can pay Stepwise instead of bringing a key, for higher allowances and premium features on Stepwise's hosted AI.
- **Enterprise (later):** per-institution licensing.

## Success looks like

- A student finishes a lab and submission noticeably faster than with the manual alone, measured by time from upload to download.
- Every required input in the manual is captured, and the filled-in document has zero misplaced or missing values.
- Students trust the output enough to submit it without re-checking every page.
- Instructors receiving Stepwise submissions cannot tell them apart from carefully hand-filled ones, except that they are more complete.

## Non-goals

- Generating answers to graded questions or simulating lab data.
- Sharing answers between students outside Enterprise mode.
  Whether lab partners may share data is a course policy, so only an institution can enable it.
- A live, as-you-type preview of the filled document.
  The step runner is the interface; the filled file is produced on Finish.
- Replacing a learning management system (Canvas, Blackboard, Moodle).
- Authoring new lab manuals from scratch.
- Supporting handwritten manuals.
  Scanned typed manuals are supported through OCR.
