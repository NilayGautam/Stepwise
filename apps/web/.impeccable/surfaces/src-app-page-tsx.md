---
version: 1
slug: "src-app-page-tsx"
primary_target: "src/app/page.tsx"
related_targets: ["src/app/(auth)","src/app/join"]
---

# Landing page

Scope: `/` (signed-out home), plus the auth pages and `/join`, which share its world. Mode: Persuade.

Audience and job: a university lab student who just got a long manual; they should believe Stepwise turns it into only the things they have to do and hands the original back filled in, then create a Lab Locker.
Proof on hand: the synthetic titration manual's real text and blanks, and the measured eval facts in PRODUCT.md. No users, testimonials, or partner claims.
Constraints: product name Stepwise; free allowance of 3 labs a month; Word and PDF; guide, not ghostwriter; no live preview.

## Direction contract

THESIS: Stepwise is the highlighter. The manual is a gray photocopy; only what the student must do is lit up in fluorescent ink, and their answers land in blue ballpoint in the original blanks. Refuses the split SaaS hero with feature cards, and the cream notebook with an italic serif.

OWN-WORLD: White copy paper; the manual's own words in toner gray Tinos (Times-metric, like every photocopied manual); Stepwise's voice in heavy Archivo. Highlighter yellow marks what to do now (the current step, the primary action), highlighter pink marks what to be careful with (safety, double-check), ballpoint blue is the student's own ink (answers, links). Photocopy signatures: slightly skewed copied pages with a hard dark gutter band, 1px toner rules, square corners, no shadows, glows, or gradients anywhere. Dark mode is the copier glass: toner black ground, the same inks.

STORY: The visitor sees a real manual page go gray while a highlighter strokes the five things to do, then sees those strokes become numbered steps, then sees the page come back with blue answers in its blanks. They believe it finds every blank and keeps the file theirs, and they create a Lab Locker.

FIRST VIEWPORT: Left column, about 40%: wordmark above, the headline "Only the parts you have to do." in heavy Archivo at display size, one line of subcopy, and the primary action "Create your Lab Locker" as a yellow highlighter block with ink text, with "3 labs a month free. Word or PDF." beside it. Right, about 60% and bleeding off the top and right edges: the photocopied titration page, skewed about -1.5deg, gutter band on its left, toner-gray Tinos text with its real blanks; highlighter strokes draw across the actionable sentences in order and pink across the CAUTION line. Sign in and Get started at top right.

FORM: The Highlighted Course Pack, position 1 on my ordered list, chosen as IMPECCABLE'S PICK over the roll. seed:494b50c47bc96047. Signature interaction: the ordered highlighter swipe, one stroke per step, replayable, mirrored by hovering a step in the list below. Motion grammar: strokes grow left to right with an exponential ease-out from a visible default; nothing else animates on entry.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Build path fallback (2026-11-27)

The user's standing choice is comp-first (`.impeccable/config.json`), and it stays recorded.
This build ran code-led instead, because image generation failed: the OpenAI key in the user's shell returned 401 expired_secret_key, so no decision comp or comp round could be produced and no comp was approved.
The user picked the direction from an HTML sketch, `.impeccable/sketches/pick.html`, which is the composition the build matches and the finish review's critique reference.
The user is told this redesign shipped without an approved comp; a comp round can run once a working image key exists.
