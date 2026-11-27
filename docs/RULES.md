# The rules

What makes a deck feel like *The Last Boring Slide* is mostly not the
shaders. It's restraint: one idea a screen, huge type, motion that means
something. `build.py` enforces the rules it can measure; the rest are here.

## The story

1. **Write the headlines first.** Read only the slide headlines in order and
   the talk should make sense. "Advisory carried the quarter." is a
   headline; "Utilization by team" is a label.
2. **One idea per slide.** If a slide needs "and", it's two slides.
3. **8 to 18 slides** for a 15 to 25 minute talk. About one a minute,
   counting steps.
4. **End on the ask.** The second-last slide is what you need from the room
   (a `list` of decisions), and the last is `end`.

## Words

- Titles: 12 words at most (`title` slides 10, `section` 6). Statements 18.
  List items 10, with up to 18 more in `detail`.
- Write sentences, not fragments, for statements and titles. Labels for
  kickers and chart titles are fine.
- **Highlight one phrase** a slide, at most: the words you'd stress out loud.
- **Speaker notes on every slide**, written as what you'll say. A slide with
  steps takes a list of notes, one per step.

## Numbers

- **Never invent a figure.** Every number comes from the material you were
  given. If it's an estimate, say so in the label.
- **Every chart and big number gets a `source`**: where it came from and
  as of when.
- Bars start at zero (the build refuses negative bars). Use `line` for a
  trend, `bars` for a comparison, `number` for the one figure that matters,
  `grid` for a scorecard, `table` only when people need to read across.
- **Highlight the bar you're talking about**, and use the `callout` step to
  say why.

## Look

- **Tone rhythm.** Mostly `dark`. Use `light` for slides people need to
  read closely (tables, compare), and `accent` for one or two statements
  you want remembered. Never two accent slides in a row.
- **Backgrounds stay behind.** The defaults are chosen per slide type. Pick
  another only for a reason: `grid` for a new section, `contour` for a
  big idea, `halftone` for a number, `rays` for a quote, `field` for a
  process, `plain` for anything dense.
- **Transitions mean something.** `ink` (a new thought), `wipe` (the next
  piece of evidence), `iris` (zooming in on a number), `split` (a new
  section), `blinds` (before and after), `pixel` (data, sparingly),
  `fade` (a quiet beat), `cut` (deliberately abrupt). The defaults are fine
  most of the time.
- **Showpieces** (`swarm`, `tower`, `dots`) are the moments people remember.
  Two or three a deck, never two in a row, each on a figure that earns it.
  One `swarm` at most: it is for THE number.
- **The boring opener** (`type: "boring"`) is a one-time joke: a plain
  default slide that falls apart when you press →. Use it for a talk
  about changing how something is done, and only as slide 1.
- Colours come from `theme`. Set the firm's colours once in a theme file
  and reuse it; don't colour individual slides.

## Firm material

- Decks with real client or firm information live in `decks/`, which is
  **never committed** (see `.gitignore`). Only `decks/example/` is tracked.
- Client names, client figures and anything confidential stay in the deck
  folder on your laptop. The built `.html` and `.pdf` are just as
  confidential as the source.
- An `.html` attachment is often blocked by email filters. Send the PDF,
  or share the `.html` through OneDrive, SharePoint or Teams files.
