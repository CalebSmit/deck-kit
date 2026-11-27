# Slide types

Every slide is one object in `"slides"`. Each takes the common fields:

| field | values | default |
|---|---|---|
| `type` | one of the types below | required |
| `tone` | `dark`, `light`, `accent` | `dark` |
| `bg` | `plain`, `aurora`, `grid`, `contour`, `halftone`, `rays`, `field` | chosen by type |
| `transition` | `ink`, `wipe`, `iris`, `blinds`, `pixel`, `split`, `fade`, `cut` | chosen by type |
| `notes` | a string, or a list with one string per step | none (the build warns) |
| `hold` | seconds autoplay waits after a step | 2.6 |
| `allowLong` | `true` lifts the word limits for this slide; a last resort | |

"Steps" are presses of → within a slide. A slide with two steps shows its
first part, then the second on the next press.

## boring
The plain default slide that falls apart. Slide 1 only.
`title`, `bullets` (up to 6), `then` (a short line shown as it falls). 2 steps; it moves on by itself.

## title
`title`* (10 words), `kicker`, `highlight`, `sub` (26 words), `meta` (author, date). 1 step.

## section
`title`* (6 words), `number` ("01"), `highlight`, `sub`. 1 step.

## statement
The sentence to remember. `text`* (18 words), `kicker`, `highlight`, `then` (a second step: the "so what"), `by`, `source`.

## number
One figure, counted up. `value`* (9 characters, e.g. `"78%"`, `"$1.4M"`, `"11d"`), `label`* (14 words),
`kicker`, `context` (a second step), `source`.

## bars
`title`*, `items`* (2 to 8 of `{"label", "value", "highlight": true}`), `prefix`/`suffix` (`"$"`, `"%"`),
`layout` (`rows` for long labels; chosen automatically past 18 characters), `callout` (a second step that
dims the other bars), `kicker`, `highlight`, `source`.

## line
`title`*, `points`* (3 to 24 of `{"label", "value"}`), `prefix`/`suffix`, `zero` (`false` to not start at zero),
`callout` (`{"at": <point index from 0>, "text"}`, a second step), `kicker`, `highlight`, `source`.

## range
A football field: each method or scenario as a bar from its low to its high on one shared scale.
`title`*, `items`* (1 to 6 of `{"label" (40 characters), "low", "high", "highlight": true}`),
`prefix`/`suffix` (`"$"`, `"M"`), `marker` (`{"value", "label"}`: a line drawn down through every bar on
the next step, such as the concluded value), `callout`, `kicker`, `highlight`, `source`.

## compare
`title`*, `left`* and `right`* (`{"label", "points": [up to 4, 12 words each]}`), `kicker`, `highlight`, `source`.
Left is step 1, right is step 2.

## steps
A process or plan. `title`*, `steps`* (2 to 5 of `{"title" (5 words), "text" (16)}`),
`build` (`each`: one step per press; `all`: together), `kicker`, `highlight`, `source`.

## list
`title`*, `items`* (2 to 5: text of 10 words, or `{"text", "detail" (18)}`), `build` (`each`, the default,
or `all`), `kicker`, `highlight`, `source`. Earlier items step back as each new one arrives.

## grid
A scorecard. `title`*, `cells`* (2 to 6 of `{"value" (8 characters), "title", "text" (18)}`), `kicker`,
`highlight`, `source`.

## table
`title`*, `columns`* (2 to 5), `rows`* (1 to 7, each as long as `columns`), `highlightRow` (index from 0),
`kicker`, `highlight`, `source`. Use `tone: "light"`.

## quote
`text`* (36 words), `by`, `role`, `highlight`.

## image
`src`* (a file next to deck.json; it is embedded), `alt`*, `title`, `caption`, `fit` (`cover`, the default,
full-bleed with a slow push-in; or `contain`, framed), `source`.

## end
`title` (default "Questions?"), `kicker`, `highlight`, `sub`, `contact`.

## swarm (showpiece)
The headline number, formed by thousands of particles that swirl in from a slow galaxy. The cursor scatters
them. `value`* (6 characters at most: `"78%"`, `"$1.4M"`), `label`* (14 words), `kicker`, `context` (a
second step), `source`. One per deck.

## dots (showpiece)
A proportion made physical: `total` dots fly in, then `count` of them light up in order while the number
counts. `count`* (whole number), `label`*, `total` (10 to 400; default 100), `kicker`, `context` (a second
step), `source`.

## tower (showpiece)
A comparison as a lit 3D skyline that rises, with the camera slowly orbiting (and following the mouse).
`title`*, `items`* (2 to 7 of `{"label" (16 characters), "value", "highlight": true}`), `prefix`/`suffix`,
`callout` (a second step that dims the others), `kicker`, `highlight`, `source`.

Without WebGL, `swarm` and `dots` fall back to `number` and `tower` to `bars`, so a deck always plays.

## Theme
```json
"theme": {"ink": "#0c0e11", "paper": "#f2eee6", "accent": "#3fe0ad", "accent2": "#7aa7ff", "display": "serif"}
```
`ink` is the dark background (and text on light slides), `paper` the light one. `display` is `serif`
(Newsreader), `grotesk` (Space Grotesk) or `sans` (Inter). `accentOnLight` and `accent2OnLight` override
the darker accent used on light slides. `"theme": "../firm-theme.json"` reads it from a file, so every
deck shares the firm's colours.
