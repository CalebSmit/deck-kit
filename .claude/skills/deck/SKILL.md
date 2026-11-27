---
name: deck
description: Make a cinematic presentation (a deck that moves, like "The Last Boring Slide") from notes, a document or data, as one offline HTML file plus a PDF. Use when the user asks for slides, a deck, a presentation or a talk in this repo.
---

# Make a deck

You write `decks/<name>/deck.json`; `build.py` turns it into `deck.html`, a
single file that plays full screen in Edge or Chrome with animated type,
charts that draw themselves and shader transitions. Read `docs/RULES.md`
once per session and `docs/SLIDES.md` for the fields of each slide type.

## 1. Get the material
Ask for, or read, what the talk is built from: notes, a report, a
spreadsheet, last quarter's deck. Every figure you use must come from it.
Ask who the audience is and how long the slot is (about one slide a minute).

## 2. Agree the storyline in chat, before any JSON
One line per slide: `type`, the headline as a sentence, and what's on it.
Read just the headlines in order: they should tell the story. Put the ask
second-last and `end` last. Show this to the user and get a yes.

Choosing a type:
| the slide says… | type |
|---|---|
| here's the one figure that matters | `number` |
| A is bigger than B | `bars` |
| it went up / down over time | `line` |
| the sentence to remember | `statement` |
| before vs after, us vs them | `compare` |
| here's the plan / the process | `steps` |
| decisions we need, options | `list` |
| a scorecard of 4 to 6 figures | `grid` |
| people need to read across rows | `table` (light tone) |
| someone else said it | `quote` |
| a photo or screenshot | `image` |

## 3. Write the deck
```bash
python build.py --new decks/<name>      # or copy decks/example/deck.json
```
Fill `deck.json`. Notes on every slide, written as what to say; one note per
step on slides with steps. A `source` on every chart and big number. If the
firm has a theme file, point `"theme"` at it instead of pasting colours.

## 4. Build and look
```bash
python build.py decks/<name>/deck.json --check
```
It refuses a deck that breaks a rule (too many words, a highlight that isn't
in the title, a bar chart with 9 bars) and says which slide. Fix the deck, not
the limits; split a slide rather than reaching for `allowLong`.
`--check` also screenshots every slide into `decks/<name>/shots/` and reports
any text that runs off a slide. **Open the PNGs and look at them**: check
that the headline reads first, nothing is crowded, and the highlight is the
phrase you'd stress. Rebuild until it's right.

## 5. Hand it over
```bash
python build.py decks/<name>/deck.json --pdf
```
Tell the user:
- `deck.html` is for presenting: open in Edge, press F for full screen, →
  to advance, P for a presenter window with notes and a timer, ? for keys.
- `deck.pdf` is for sending: email filters often block `.html` attachments.
- Both are as confidential as what's in them, and `decks/` is never committed.

## Don't
- Don't invent numbers, quotes or client names. Ask.
- Don't edit `engine/` to make one deck work; if the engine needs a change,
  say so and make it for every deck.
- Don't commit anything under `decks/` except `decks/example/`.
