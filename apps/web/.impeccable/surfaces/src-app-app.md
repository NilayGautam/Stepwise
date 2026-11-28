---
version: 1
slug: "src-app-app"
primary_target: "src/app/(app)"
related_targets: ["src/app/(lab)","src/components"]
---

# Signed-in app

Scope: the Lab Locker, the step runner, Finish, Trash, Settings, and a lab opened through a room code. Mode: Operate.

Audience and job: a student organizing labs at home, and working through steps at the bench on a phone or laptop, often on a shared lab computer, gloved, under bright light.
Important states: processing sections arriving, low-confidence fields to confirm, safety notes, empty and failed states, finished with downloads, guest access through a room code.
Constraints: one-handed phone use with large targets, full keyboard support for the Locker, reduced motion respected.

## Direction

Inherits the Highlighted Course Pack world from the landing page brief (`src/app/page.tsx`).
Yellow highlighter is the current step and the primary action; pink is safety and double-check; ballpoint blue is the student's answers. Inputs are the manual's own blanks: an underline with blue ink above it. A lab's progress is a highlighter stroke across its name, as long as the share of steps done. The source passage of a step is shown as a photocopied excerpt with the step's sentences highlighted.
