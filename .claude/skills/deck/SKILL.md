---
name: deck
description: Make a cinematic presentation that moves (particle numbers, 3D towers, charts that draw themselves, shader transitions), in the style of "The Last Boring Slide", from notes, a document or a spreadsheet. Outputs one offline HTML file to present, a PowerPoint (.pptx) with each step as a click, and a PDF to send. Use whenever the user asks for slides, a deck, a presentation, a talk or a "PowerPoint" in this repo.
---

# Make a deck that makes the room sit up

The goal is not "slides with animation". It is a talk where every screen
carries one idea, the numbers arrive as events, and two or three moments
make people ask "how did you make this?". You write
`decks/<name>/deck.json`; `build.py` turns it into `deck.html`.

Read `docs/RULES.md` once per session and `docs/SLIDES.md` for each type's
fields. Never edit `engine/` to make one deck work.

## 1. Understand the job (ask; don't guess)

Before anything else, know:
- **The material.** Notes, a report, a spreadsheet, last quarter's deck. Read
  all of it. For a spreadsheet, open it with Python (csv, or openpyxl if
  installed) and work out the figures yourself; show the user the
  arithmetic for anything you calculate.
- **The room.** Who's watching, what they already know, what they decide.
- **The slot.** Minutes available. Plan about one slide a minute, counting
  each step.
- **The one sentence.** If the room remembers one thing, what is it? If the
  user can't say, propose one and confirm it. It becomes the `statement`
  slide at the turn of the story.

Ask in one short message, only for what you can't find in the material.

## 2. Find the story

Pick a shape:
- **Situation, complication, resolution.** Where we are, what's wrong or
  changed, what we do. Fits most reviews and proposals.
- **Before / after / how.** For a change people should adopt.
- **The number, why, what next.** For results: lead with the figure.

Then draft headlines only, one per slide, as full sentences that make a
claim: "Advisory carried the quarter." not "Utilization by team". Read
them in order out loud (in your head). If the story doesn't hold from
headlines alone, fix it before choosing slide types.

## 3. Choreograph: calm slides and showpieces

A deck that is all fireworks is as tiring as one that is all bullets. Plan
the rhythm on purpose:

- **Opening (slides 1 to 2).** For a talk about change or about AI, open with
  `boring`: a plain default slide that falls apart on the first press.
  Otherwise a `title` with a highlighted phrase.
- **Two or three showpieces**, never adjacent, each on a figure that
  deserves it:
  - `swarm`: the headline number (6 characters at most), formed by thousands
    of particles. Use it once, for THE number.
  - `tower`: a comparison of 2 to 7 things as a lit 3D skyline, camera
    orbiting. Best when one item clearly wins (highlight it) and the
    callout step explains the gap.
  - `dots`: a proportion made physical ("92 of every 100"). Best when the
    reader should feel the misses as well as the hits.
- **Everything between is calm**: `statement`, `line`, `bars`, `compare`,
  `steps`, `grid`, `table`, `list`, `quote`.
- **The turn**: one `statement` in `tone: "accent"` for the one sentence.
- **The ask**: a `list` of decisions, second last. Then `end`.

Choosing the type for an idea:
| the slide says… | type |
|---|---|
| THE number of the talk | `swarm` |
| a proportion, "x of every y" | `dots` |
| A beats B beats C (2 to 7 items) | `tower` (showpiece) or `bars` (calm) |
| one figure, not the headline | `number` |
| it moved over time | `line` (use `callout` on the turning point) |
| ranges side by side: valuation methods, scenarios, estimates | `range` (a football field; `marker` for the conclusion) |
| the sentence to remember | `statement` |
| before vs after | `compare` |
| a plan or process | `steps` with `build: "each"` |
| decisions or options | `list` |
| four to six figures at once | `grid` |
| people must read across rows | `table` in `tone: "light"` |
| someone else's words | `quote` |
| a photo or screenshot | `image` |

Use steps (a second press) to stage a reveal: the `context` of a number,
the `callout` on a chart, the `then` of a statement, the right side of a
compare. Each step is a sentence you say.

## 4. Show the plan, get a yes

Post the storyline as a table: number, type, headline, what's on it, the
showpieces marked. Include your talk-time estimate. Wait for the user's
go-ahead or changes. This is the cheapest moment to change direction.

## 5. Write the deck

```bash
python build.py --new decks/<name>     # starter; or copy decks/example/deck.json
```

- **Words.** The build enforces the limits; aim well under them. Kickers are
  two or three words. Highlight the one phrase you'd stress out loud.
- **Numbers.** Only from the material. Every chart and figure gets a
  `source` ("Source: time-entry export, 30 Sept"). Round the way the room
  talks ("$1.4M", not "$1,412,387"). If you derived a figure, say so in the
  notes.
- **Notes.** On every slide, written as what to say, one per step. Short
  spoken sentences. The build prints the talk time they add up to; it
  should land near the slot.
- **Tone.** Mostly `dark`; `light` for tables and dense compares; `accent`
  for the turn, once or twice.
- **Theme.** If `decks/firm-theme.json` exists, use `"theme": "../firm-theme.json"`.

## 6. Build, look, fix (twice at least)

```bash
python build.py decks/<name>/deck.json --check --frames
```

The build refuses rule-breaking decks and names the slide. Fix the content
(say less, split the slide) rather than reaching for `allowLong`.
`--check` writes `decks/<name>/shots/`: every slide finished (`NN.png`)
and, with `--frames`, half a second and a second and a half into its first
step (`NN-at0.5.png`, `NN-at1.5.png`). **Open the PNGs and look.** Check:

- [ ] The headline reads first; nothing competes with it.
- [ ] Nothing is cramped, clipped or overlapping (tower labels, callouts).
- [ ] The highlight lands on the phrase you'd stress.
- [ ] Charts are honest: bars start at zero, the highlighted item is the one
      the headline names, the callout points at the right place.
- [ ] Showpieces are spaced out and each is on a figure worth it.
- [ ] Mid-animation frames show motion heading somewhere sensible.
- [ ] Every figure traces to the material (list them for the user).

Fix and rebuild until the whole sheet passes.

## 7. Hand it over

```bash
python build.py decks/<name>/deck.json --pdf --pptx
```

Tell the user, briefly:
- `deck.html` to present: open in Edge, **F** full screen, **→** advance,
  **P** presenter window (notes, timer, next), **O** overview. Moving the
  mouse over a swarm scatters it; over the towers it turns the camera.
- `deck.pptx` for anyone who works in PowerPoint: it looks exactly like
  the HTML, each step is a click (a fade), and the notes are in the
  speaker notes. The motion between steps is the HTML's alone, and the
  words are pictures: to change one, edit deck.json and export again.
  Present from the HTML when you can; the PowerPoint is for rooms and
  people that need one.
- `deck.pdf` to send. Email often blocks `.html`; share that through
  OneDrive or Teams instead.
- Every figure used and where it came from, and anything you calculated.
- The talk time from the notes.

## Never
- Invent a number, quote, client name or result. Ask.
- Put firm or client material anywhere but `decks/` (never committed).
- Use more than one `swarm` or `boring` in a deck.
