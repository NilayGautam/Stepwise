---
name: Stepwise
description: The highlighted course pack - a gray photocopied manual with only the parts you have to do lit up.
colors:
  highlighter-yellow: "#f6ec2e"
  highlighter-yellow-hover: "#ebe01a"
  highlighter-yellow-soft: "#fcf8b8"
  highlighter-pink: "#ff6aa6"
  highlighter-pink-soft: "#ffe0ed"
  highlighter-pink-ink: "#a3004a"
  ballpoint-blue: "#1f3fcf"
  ballpoint-blue-hover: "#1832a8"
  ballpoint-blue-soft: "#e7ebfc"
  copy-paper: "#ffffff"
  surface-sunken: "#f2f2f1"
  toner-rule: "#dcdcda"
  toner-rule-strong: "#a9a9a6"
  ink: "#141414"
  ink-muted: "#4f4f4d"
  ink-faint: "#6e6e6b"
  toner-gray: "#8a8a87"
  gutter-band: "#262626"
  success: "#137a3c"
  success-soft: "#dcf5e4"
  danger: "#c0231b"
  danger-soft: "#fde7e5"
typography:
  display:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "88px"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 108"
  display-md:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "76px"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 108"
  display-sm:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "64px"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 108"
  headline:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "52px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 108"
  page:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "40px"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 108"
  heading:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 108"
  title-lg:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 108"
  title:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 108"
  lead:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.625
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
    fontFeature: "'tnum'"
  small:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.4
  caption:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.4
  micro:
    fontFamily: "Geist Mono, ui-monospace, 'SF Mono', Menlo, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.4
    fontFeature: "'tnum'"
  manual:
    fontFamily: "Tinos, 'Times New Roman', Times, serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  xs: "1px"
  sm: "2px"
  md: "2px"
  lg: "3px"
  xl: "4px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
  "14": "56px"
  gutter-mobile: "20px"
  gutter-desktop: "40px"
  container: "1320px"
components:
  button-primary:
    backgroundColor: "{colors.highlighter-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.highlighter-yellow-hover}"
  button-secondary:
    backgroundColor: "{colors.copy-paper}"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  button-secondary-hover:
    backgroundColor: "{colors.surface-sunken}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  button-soft:
    backgroundColor: "{colors.ballpoint-blue-soft}"
    textColor: "{colors.ballpoint-blue}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  button-link:
    textColor: "{colors.ballpoint-blue}"
    padding: "0"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.copy-paper}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  input-boxed:
    backgroundColor: "{colors.copy-paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "40px"
  input-blank:
    backgroundColor: "transparent"
    textColor: "{colors.ballpoint-blue}"
    typography: "{typography.lead}"
    rounded: "0"
    padding: "0 4px"
    height: "44px"
  badge-neutral:
    textColor: "{colors.ink-muted}"
    typography: "{typography.caption}"
    rounded: "{rounded.xs}"
    padding: "0 8px"
    height: "24px"
  badge-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    rounded: "{rounded.xs}"
    padding: "0 8px"
    height: "24px"
  badge-caution:
    backgroundColor: "{colors.highlighter-pink-soft}"
    textColor: "{colors.highlighter-pink-ink}"
    rounded: "{rounded.xs}"
    padding: "0 8px"
    height: "24px"
  card-lab:
    backgroundColor: "{colors.copy-paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "16px"
  dialog:
    backgroundColor: "{colors.copy-paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "24px"
    width: "448px"
  step-list-item-active:
    backgroundColor: "{colors.highlighter-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.xs}"
    padding: "8px"
  option-selected:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "10px 12px"
  choice-answer-selected:
    backgroundColor: "{colors.ballpoint-blue-soft}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.xs}"
    padding: "10px 14px"
    height: "48px"
  drop-target:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.copy-paper}"
    rounded: "{rounded.xs}"
---

# Design System: Stepwise

## Overview

**Creative North Star: "The Highlighted Course Pack"**

Stepwise is the highlighter laid over a photocopied lab manual.
The manual itself is quiet: white copy paper, Times text, 1px toner rules, and the hard dark band a copier leaves along a bound gutter.
Only what the student must do is lit in fluorescent ink, and the student's own answers land in ballpoint blue on the manual's blanks.

The interface is flat, square-cornered, and dense in the way a course pack is dense: ruled lists, tight cards, no ornament between the reader and the next step.
Stepwise speaks in heavy, slightly wide Archivo; the manual's own words stay in Tinos, the Times-metric face every photocopied handout is set in.
Dark mode is the copier glass: a toner-black ground carrying the same three inks, while illustrative copied pages stay white stock.

Color is semantic before it is decorative.
Yellow means "do this now", pink means "be careful", blue means "you wrote this".
Everything else is gray or ink.

**Key Characteristics:**
- White copy paper, toner grays, and ink as the whole neutral system, with three inks on top.
- Yellow reserved for the current step, the one primary action, and progress toward done.
- Highlighter marks on live text: the current step's title, the manual's cautions, selection, and progress.
- Answers as blue ink on an underline, never as text in a box.
- Square corners (1-4px), 1px rules for separation, no shadows anywhere.
- The manual quoted in Tinos, with a black gutter band wherever a copied excerpt appears.

## Colors

A grayscale photocopy carrying three fluorescent and ballpoint inks, each with one meaning.

### Primary
- **Highlighter Yellow** (`highlighter-yellow`): the current step and the one primary action on a view.
  It fills the active row of the runner's step list, marks the current step's title, fills the primary button and the toast's action, and draws progress (the runner header stroke, the upload bar, and the stroke behind a lab card's name).
  On the landing page it also strokes the actionable sentences of the copied manual and the key phrase of the hero headline, and fills the closing call-to-action band, which is the same meaning: the parts you have to do.
  Selecting text paints it yellow, because selecting is highlighting.
  Its hover is a deeper yellow (`highlighter-yellow-hover`).
  In dark mode it stays nearly the same yellow (#f2e72b).

### Secondary
- **Highlighter Pink** (`highlighter-pink`): safety and double-check only.
  It strokes the manual's caution text, and it borders low-confidence field warnings.
  Text in pink contexts uses the deep magenta ink (`highlighter-pink-ink`) on the pale pink tint (`highlighter-pink-soft`); in dark mode the ink lightens to #ff9cc5 on #3d1527.

### Tertiary
- **Ballpoint Blue** (`ballpoint-blue`): the student's own writing and everything they can follow.
  Answers in blanks, the chosen option of a choice question, links, completed-step checks, the caret, native control accents, and the focus ring.
  Its soft tint (`ballpoint-blue-soft`) backs a focused blank, a chosen answer option, and the soft button.
  In dark mode it lifts to a periwinkle (#93a6ff) so it reads on the copier glass.

### Neutral
- **Copy Paper** (`copy-paper`): page background and every surface in light mode; dark mode uses #131313 for the page, #1a1a1a for surfaces, and #212121 for raised dialogs.
- **Sunken Toner** (`surface-sunken`): hover fills, icon wells, selected settings options, the active theme in the user menu, and the empty track under a progress stroke.
- **Toner Rule** (`toner-rule`): hairline dividers between list rows and card footers.
- **Strong Toner Rule** (`toner-rule-strong`): the 1px border of cards, inputs, secondary buttons, and copied excerpts.
- **Ink** (`ink`): primary text, the 1.5px blank underline, 2px section rules in the runner, and the border of a selected settings option.
  As a ground under paper-colored text it is the inverse state: drop targets while dragging, the chosen destination in the move dialog, tooltips, the avatar, the available pips of the free-labs meter, and the guest bar.
- **Muted Ink** (`ink-muted`) and **Faint Ink** (`ink-faint`): secondary text and metadata; faint ink is also the placeholder color.
- **Toner Gray** (`toner-gray`): the manual's own words as the illustrative landing photocopy renders them.
  It is 3.9:1 on white, so it is for decorative copied pages only; inside the app the manual is quoted in ink.
- **Gutter Band** (`gutter-band`): the dark copier band along the left edge of every copied page and source excerpt (12px, widening to 20px on landing pages from 640px).

### Status
- **Success** (`success`, `success-soft`): green on a pale green tint, for the Finished status badge and confirmed outcomes.
- **Danger** (`danger`, `danger-soft`): red for destructive actions and errors.

### Named Rules
**The Three Inks Rule.** Yellow is what to do now, pink is what to be careful with, blue is what the student wrote or can follow.
An ink never borrows another's job, and nothing else on the page is colored.

**The One Yellow Rule.** A view has at most one yellow action, and it is the next thing to do.
Actions that are not yet the next thing, such as Finish before every step is done, stay secondary.
Selections, statuses, drop targets, icon wells, and meters are ink, toner, or blue, never yellow.

**The Inverse Ink Rule.** A transient "this one" state, such as a drop target or a chosen destination, flips to an ink ground with paper text instead of borrowing an ink color.

**The Dark Text On Highlighter Rule.** Anything on yellow or pink keeps `ink` (#141414) text in both themes, because a highlighter mark is the same on any paper.

## Typography

**Display Font:** Archivo at weight 800, width 108% (with ui-sans-serif, system-ui)
**Body Font:** Archivo (with ui-sans-serif, system-ui, -apple-system, Segoe UI)
**Manual Font:** Tinos (with Times New Roman, Times)
**Mono Font:** Geist Mono (with ui-monospace, SF Mono, Menlo)

**Character:** Two voices on one page.
Archivo, heavy and slightly expanded with tight tracking (-0.035em), is Stepwise talking; Tinos is the course's manual being quoted.

### Hierarchy
Every text size comes from one named scale of thirteen steps, defined as `--text-*` tokens in `src/app/globals.css`: micro 11, caption 13, small 14, body 15, lead 17, title 20, title-lg 24, heading 32, page 40, headline 52, display-sm 64, display-md 76, display 88 (px).
- **Display** (800, `display` from 1280px, `display-md` from 640px, `headline` on phones, line-height 0.95): the landing hero headline only, with its key phrase highlighted.
- **Display Small** (800, `display-sm`, line-height 0.95): the closing call-to-action headline on the landing page from 640px, `page` on phones.
- **Headline** (800, `headline` from 640px, `page` on phones, line-height 1): landing section heads.
- **Heading** (800, `heading`, line-height 1.05-1.08): the runner's end-of-lab states.
- **Title** (800, `title` and `title-lg`, line-height 1.15-1.2): lab card names and the step list's header at `title`; the runner's current step title, dialog titles and landing definition terms at `title-lg`.
- **Step instruction** (400, `title`, line-height 1.5, ink): a step's detail in the runner, at reading size for the bench, at most 38rem wide.
- **Lead** (400, `lead`, line-height 1.625): landing subcopy, step details, answers in blanks (numbers in Geist Mono), safety notes in Tinos, and the runner lab name in the display voice.
- **Body** (400, `body`, line-height about 1.6): interface copy and option text, with tabular numerals on by default; quoted source passages in Tinos.
- **Small** (`small`): step list rows, button text, boxed option labels, the search field.
- **Caption** (500, `caption`): metadata rows, badges, field help, secondary links, tooltips, the guest bar.
- **Micro** (`micro`): Geist Mono step counts, file format tags, and tabular readouts.

### Named Rules
**The Two Voices Rule.** The manual's own words are set in Tinos; Stepwise's words are set in Archivo.
Never set Stepwise's interface copy in Tinos, and never paraphrase a manual quote into Archivo.

**The Named Scale Rule.** Text sizes come only from the thirteen `--text-*` steps.
A new size means a new named step, not an arbitrary pixel value.

**The Highlighted Headline Rule.** The current step's title carries a highlighter mark, and drops it once the step is done.
The title stays at `title-lg`: a highlighter mark is for emphasis at reading sizes, and a solid fluorescent band behind display-size type is tiring to look at.

### Email
Transactional email (`src/server/email.ts`) is outside the web scale's mechanism, because email HTML cannot read CSS variables, but it uses the same values written inline.
The wordmark is 17px at weight 800 (lead), the message 15px (body), the action 14px bold (small), and the footer 13px (caption).
It uses the system sans stack rather than Archivo, the sunken toner page, a copy-paper card with a 1px ink border and 2px corners (`rounded.sm`), and a yellow action with ink text.

## Layout

The landing page sits in a 1320px container with 20px gutters on phones and 40px from 640px.
Its hero is a 5:7 split from 1024px: copy left, a copied manual page right that bleeds off the top and right edges.
Landing sections stack with 80px vertical padding, 112px from 1024px, and are separated by full-width 1px rules rather than background changes, except the closing call to action, which is a full-bleed yellow band.

The signed-in runner is a two-pane layout: a left step list (sections titled in bold, each with a mono done/total count) and a reading column for one step at a time, about 672px wide.
On phones the step's Back and Next actions dock to a bottom bar above a 1px ink rule.
The Locker is a grid of square-cornered cards.

Spacing follows a 4px base with 8, 12, 16, 20, 24, and 32px as the working steps, and 56px between major hero columns.
Touch targets for runner actions and choice options are 44-48px tall.

## Elevation & Depth

The system is flat.
The shadow tokens are defined as `none`, and no component sets a shadow.
Surfaces separate by 1px toner rules, a 2px ink rule where a section needs weight, or a change from copy paper to the sunken toner fill.
Dialogs sit on a scrim (ink at 42% in light mode, black at 66% in dark) with a 1px ink border instead of a lift.
The only sense of depth is physical: illustrative copied pages on the landing page are rotated about -1.5 degrees, as if laid on the desk.

### Named Rules
**The Toner Rule.** No shadows, glows, blurs, or color gradients.
If a surface needs separating, draw a rule.
A `linear-gradient` of one color repeated is allowed as the mechanism for a growing highlighter fill, because it renders as a solid stroke.

## Shapes

Corners are square in spirit: 1px for badges, step rows, and choice options, 2px for buttons, inputs, cards, panels, empty states, and dialogs.
The 3px and 4px steps exist in the radius scale but the build no longer reaches for them.
The highlighter mark is the one irregular shape: uneven corner radii (0.06em, 0.16em, 0.08em, 0.14em) imitate a chisel tip, and the mark wraps line by line like a real stroke.
Round shapes are reserved for things that are round in life: radio dots, the user's initial avatar, and the free-labs meter's pips.
Blanks have no box and no radius, only a bottom rule.

## Components

### Buttons
Flat, square, and immediate.
- **Shape:** gently squared (2px).
- **Primary:** a highlighter block, yellow with ink text, semibold, 40px tall with 16px side padding; 32px and 48px sizes exist. One per view.
- **Hover / Focus:** hover deepens the yellow; press nudges the button down 1px; focus is a 2px ballpoint-blue outline offset 2px; transitions run 100ms on color only.
- **Secondary:** copy paper with a strong toner border that turns to ink on hover. Finish is secondary until every step is done, then becomes primary.
- **Inverse outline:** on the ink guest bar, a secondary button with a transparent fill, paper text, and a 40% paper border that turns solid on hover.
- **Ghost:** muted ink text, sunken fill on hover.
- **Soft:** ballpoint-blue text on the blue tint with a 30% blue border.
- **Link:** ballpoint blue, underlined at a 4px offset.
- **Danger:** solid danger red with white text, for irreversible actions only.

### Badges
- **Style:** 24px tall, 1px corners, semibold `caption` text.
- **State:** lab statuses that are still under way (needs start, processing, ready, in progress) are neutral, a strong toner outline with muted text; finished is green on green tint; failed is red on red tint; caution is pink ink on pink tint; a blue-on-blue-tint tone exists for informational tags.

### Cards / Containers
- **Corner Style:** 2px.
- **Background:** copy paper (dark surface in dark mode).
- **Shadow Strategy:** none; see Elevation & Depth.
- **Border:** 1px strong toner rule, turning ink on hover.
- **Internal Padding:** 16px, with a 1px toner-rule footer row for metadata.
- **Empty states:** a 2px-cornered panel with a dashed strong toner border and a sunken icon well in ink.

### Inputs / Fields
Two kinds, by whose words they hold.
- **Blank (answers):** the manual's blank. No box, a 1.5px ink underline, the answer in ballpoint blue at `lead` (numbers in Geist Mono with the unit set inside the line at right). Hover adds the sunken fill; focus turns the underline blue over a 60% blue tint. Multi-line blanks keep the 1.5px rule on all sides.
- **Boxed (interface):** settings, search, and room codes use a box with a 1px strong toner border and 2px corners; focus turns the border blue with a 2px blue ring at 25%.
- **Chosen answer option:** in the runner, a choice question's options are 48px rows with 1px corners and a toner border; the chosen one is the student's answer, so it takes a blue border on the blue tint with a blue check or radio dot.
- **Selected setting:** a choice outside the runner (the API provider in Settings and in the New lab dialog) takes an ink border on the sunken surface; unselected options have a toner border.
- **Error:** the border or underline turns danger red, with a caption-size red message below.
- **Low confidence:** a pink-bordered strip on pink tint above the field, with a warning icon in pink ink and a confirm action.

### Navigation
- **Runner step list:** `small` rows with 1px corners; the current step is a solid yellow row with semibold ink text, done steps show a blue check, upcoming steps show a faint number, and steps with a safety note carry a small pink shield.
- **Runner header:** the lab name in the display voice, a done count, and a thin yellow stroke underneath that grows to the share of steps done.
- **Landing header:** wordmark left, a plain "Sign in" and a small yellow "Get started" right.
- **Guest bar:** a 44px ink band across the top of a lab opened with a room code, with the logo mark, caption text in paper, and an inverse outline button.

### Drag and Drop
While a lab is dragged, the folder it would land in (a folder card's icon well, a folder-tree row, or a breadcrumb drop zone) flips to ink with paper text, and the folder card's border turns ink over the sunken surface.
The move dialog's chosen destination uses the same inverse ink row.

### Menus
The user menu's active theme is a sunken row with semibold ink text.

### Runner Step
- **Step kind:** a `small` line under the title says what the step asks for. Steps that collect answers say "Write down 2 answers" in semibold ballpoint blue with a pen icon, because blue is the student's writing; waits say "Wait" in ink; everything else says "Nothing to write down" in muted ink. Durations sit on the same line.
- **Answers:** a step's answer blanks sit under a 2px ballpoint-blue rule, the only rule on the step, so where to write is unmistakable.
- **Step list:** rows for steps that collect answers carry a small blue pen at the right.
- **You'll need:** the equipment and materials the manual names for a step, as a checklist on the sunken surface with no border: `lead` items with 20px square ink boxes that tick in blue, and a mono count. Ticks are kept on the device.
- **Uses your earlier answers:** answers from an earlier section that a step only uses (a calculation's measurements) are listed on the sunken surface as label, the answer in blue, and a "Change" link back to the step that collects them, instead of repeating their inputs.
- **Calculate:** a secondary "Calculate from your data" button with the spelled-out formula behind a "How it's worked out" disclosure, never a bordered box.

### Free-Labs Meter
A small bordered panel with a row of rounded pips, ink for labs still available and toner rule for labs used, with a mono count.

### Copied Page (signature)
An illustrative excerpt of the manual rendered as a photocopy on the landing page: white stock in both themes, a 1px strong toner border, a dark gutter band down the left edge, Tinos text in toner gray, rotated -1.5 degrees by default.
Actionable sentences carry yellow highlighter strokes, cautions carry pink ones, and filled blanks show answers in blue Archivo on a gray underline.

### Source Excerpt (signature)
In the runner, "View in manual" reveals the step's source passages as a box with a 1px strong toner border, a 12px black gutter band at its left edge, and the manual's words quoted in Tinos ink at `body`.
It is a plain quote with no highlights and no tilt, because here it is evidence to check, not a demonstration.

### Highlighter Stroke (signature)
The mark that carries the system.
Static, it is a yellow (or pink) fill behind text with chisel-tip corners and dark text.
Animated, it draws left to right over 700ms with an exponential ease-out, strokes staggered 380ms apart in reading order.
On a lab card the stroke behind the lab's name is exactly as long as the share of steps done, and disappears once the lab is finished.
Progress bars are the same idea: an 8px sunken track with a yellow fill.

### Logo (signature)
The wordmark is lowercase "stepwise" in Krona One with a highlighter stroke behind "step": the product's own mark on the part that matters.
Krona One appears nowhere else; the lettering is outlined into SVG paths (`src/components/brand/logo.tsx`), so no page loads the font.
The stroke covers the letters' full height, with slanted chisel ends, so "step" is dark ink on yellow from ascender to descender in both themes; "wise" takes the page's ink.
It is the one permanent yellow on a page and is exempt from the One Yellow Rule, because it is the name, not an action.
The wordmark stands alone at 24px tall in headers, sidebars and the 404 page, left-aligned with the content below it.
The square mark is the wordmark's "s" under the same stroke, on copy paper with an ink border; it is the favicon (`src/app/icon.svg`), the home-screen icon (`src/app/apple-icon.png`, borderless), and the compact mark on the phone camera page and the guest bar.
Never set the mark beside the wordmark: two strokes side by side shout.

### Safety Note (signature)
The manual's caution quoted word for word in Tinos ink at `lead`, under a pink highlighter stroke, with a pink-ink shield icon beside it.
There is no box: the stroke is the warning, exactly as a student would mark it in the margin.

### Dialog
Max 448px wide, 2px corners, 1px ink border (strong toner in dark mode), 24px padding, title in the display voice at `title-lg`, appearing with a 160ms rise of 3px.

## Do's and Don'ts

### Do:
- **Do** use exactly one highlighter-yellow action per view, and let it be the thing to do now.
- **Do** show a chosen answer in ballpoint blue and a transient target in inverse ink.
- **Do** quote the manual in Tinos, verbatim, with a gutter band when it appears as an excerpt.
- **Do** put every answer a student types on a blank: a 1.5px ink underline with ballpoint-blue text above it.
- **Do** mark a safety note with a pink highlighter stroke over the manual's own words.
- **Do** separate surfaces with 1px toner rules (`toner-rule`, `toner-rule-strong`) and use a 2px ink rule for weight.
- **Do** take every text size from the named `--text-*` scale.
- **Do** keep dark text on yellow and pink in both themes.
- **Do** animate only highlighter strokes on entry, with the 700ms exponential ease-out, and honor reduced motion.

### Don't:
- **Don't** use shadows, glows, blurs, or multi-color gradients; the shadow tokens are `none` on purpose.
- **Don't** use yellow for statuses, meters, selections, drop targets, icon wells, or actions that are not yet the next step.
- **Don't** use pink for anything but safety and double-check, or blue for anything but the student's own words, links, and focus.
- **Don't** put a safety note in a box; the pink stroke is the treatment.
- **Don't** round corners past 2px on new components, or use pills, except for things round in life (radio dots, avatars, meter pips).
- **Don't** set interface copy in toner gray (`toner-gray`); it fails contrast at reading sizes.
- **Don't** put answers in boxed inputs inside the runner; boxes are for app chrome.
- **Don't** return to the cream-paper notebook look with an italic serif display face.
