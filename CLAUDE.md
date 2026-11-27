# deck-kit

Presentations that move, in the style of "The Last Boring Slide", as one
offline HTML file. To make a deck, use the `deck` skill
(`.claude/skills/deck/SKILL.md`).

## How it fits together
- `decks/<name>/deck.json` is the deck: a theme and a list of slides, each a
  type with its fields (`docs/SLIDES.md`).
- `build.py` (Python standard library only) checks the deck against the rules
  (`docs/RULES.md`), then writes `deck.html`: fonts, styles, player and deck
  data inlined, so it needs no network and no install. `--check` screenshots
  every slide with headless Edge or Chrome and audits the layout; `--pdf`
  prints one; `--pptx` renders every step and lays them up as a
  PowerPoint (`export_pptx.py`), one slide per deck slide, a click per step.
- `engine/deck.js` is the player. What's on screen is a pure function of
  (slide, step, seconds into the step); never add state that accumulates
  frame to frame, or Back, jumping by URL, print and screenshots stop
  matching. Three WebGL canvases: `#bg` (backgrounds) and `#scene`
  (particles for `swarm` and `dots`, the 3D `tower`) behind the 1920x1080
  stage, `#fx` (grain, vignette, transitions) in front. The mouse is the
  one outside input, read each frame, never stored into the picture.
  Without WebGL the showpieces fall back to `number` and `bars`, and the
  rest to flat colour; a deck always plays.
- `engine/fonts/` are open-licence fonts (SIL OFL, `LICENSES.txt`).

## Rules
- `decks/` is git-ignored except `decks/example/`. Firm and client material
  never goes into the repository; the repo is public.
- Slide text is set with `textContent`, never `innerHTML`: deck text is data.
- A change to the engine is checked by rebuilding `decks/example` with
  `--check` and looking at the screenshots, then `python -m unittest`.
