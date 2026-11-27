# deck-kit

Presentations that move: a headline number that forms out of thousands of
particles, a comparison that rises as a lit 3D skyline while the camera
orbits, proportions as dots that light up one by one, type that writes
itself in, charts that draw, ink and iris transitions over slow shader
backgrounds. Move the mouse and the particles scatter and the camera turns. Inspired by *The Last Boring Slide*. You (or Claude) write a
short `deck.json`; one command turns it into a single offline `.html` file
that plays full screen in Edge or Chrome, plus a PowerPoint and a PDF to send round.

The engine here is written from scratch; it borrows ideas, not code.

## Set up (Windows work laptop)

You need Git, Python 3.10 or newer, and Edge (already on Windows).

```powershell
git clone https://github.com/CalebSmit/deck-kit
cd deck-kit
python build.py decks/example/deck.json
start decks\example\deck.html
```

Press → to step through, `F` for full screen, `?` for every key.

## Make a deck with Claude Code

Open the folder in VS Code with Claude Code and ask, for example:

> Make a deck for Thursday's team meeting from the notes in
> decks/q4-review/notes.md. Ten minutes, partners in the room.

Claude uses the `deck` skill in `.claude/skills/deck/`: it agrees the
storyline with you first, writes `decks/q4-review/deck.json`, builds it,
looks at screenshots of every slide, and fixes what's off.

By hand:

```powershell
python build.py --new decks/q4-review          # a starter deck.json
python build.py decks/q4-review/deck.json --check --frames   # build, screenshots (finished and mid-motion), layout audit
python build.py decks/q4-review/deck.json --pdf     # a PDF to send
python build.py decks/q4-review/deck.json --pptx    # a PowerPoint: same look, each step a click, notes included
```

## Presenting

| key | does |
|---|---|
| → Space PgDn, click | next |
| ← PgUp | back |
| F | full screen |
| P | presenter window: notes, timer, what's next |
| N | notes along the bottom |
| O | every slide at once; click one to jump |
| A | autoplay |
| B | black screen |

A clicker works (it sends PgDn and PgUp). `deck.html#5` opens at slide 5.

## Sharing

- Send the **PDF**. Many email filters block `.html` attachments.
- Need **PowerPoint**? `--pptx` writes `deck.pptx`: every slide exactly as
  it looks in the HTML, each step a click that fades in, your notes in the
  speaker notes. It opens on any meeting-room PC and drops into Teams. The
  slides are pictures, so edit `deck.json` and export again to change a
  word; the particles and camera moves play only in the HTML.
- To let someone play it, share the `.html` through OneDrive, SharePoint or
  Teams; they download it and open it in Edge.
- Everything under `decks/` stays on your laptop: the folder is git-ignored,
  except the invented example.

## Your firm's colours

Make `decks/firm-theme.json`:

```json
{"ink": "#0b1b2b", "paper": "#f4f1ea", "accent": "#c8a24a", "accent2": "#7aa7ff", "display": "serif"}
```

and in each deck write `"theme": "../firm-theme.json"`.

## What's in here

| path | what |
|---|---|
| `.claude/skills/deck/SKILL.md` | how Claude makes a deck |
| `docs/RULES.md` | the design rules (the build enforces the measurable ones) |
| `docs/SLIDES.md` | every slide type and its fields |
| `build.py` | check, build, screenshot, PDF, PowerPoint; standard library only |
| `export_pptx.py` | writes the .pptx (a zip of PowerPoint XML, no packages needed) |
| `engine/` | the player (`deck.js`), styles, fonts |
| `decks/example/` | an invented sample using every slide type, showpieces included |
| `tests/` | `python -m unittest` |

Fonts: Inter, Space Grotesk, JetBrains Mono and Newsreader, under the SIL
Open Font License (`engine/fonts/LICENSES.txt`).
