#!/usr/bin/env python3
"""Build a deck: deck.json in, one offline deck.html out.

    python build.py decks/example/deck.json            # build
    python build.py decks/example/deck.json --check    # build, then screenshot every slide and audit the layout
    python build.py decks/example/deck.json --pdf      # build, then save a PDF to send round

Standard library only, so it runs on a locked-down work laptop. --check and
--pdf drive Edge or Chrome headless (whichever is installed); set
DECK_BROWSER to a browser's path to choose one.
"""
from __future__ import annotations

import argparse
import base64
import concurrent.futures as cf
import html
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENGINE = ROOT / "engine"

FONTS = [  # (family, file, weight range, style)
    ("Inter", "inter-latin-wght-normal.woff2", "100 900", "normal"),
    ("Space Grotesk", "space-grotesk-latin-wght-normal.woff2", "300 700", "normal"),
    ("JetBrains Mono", "jetbrains-mono-latin-wght-normal.woff2", "100 800", "normal"),
    ("Newsreader", "newsreader-latin-opsz-normal.woff2", "200 800", "normal"),
    ("Newsreader", "newsreader-latin-opsz-italic.woff2", "200 800", "italic"),
]

# ---------------------------------------------------------------- the rules
# Limits are the design rules in docs/RULES.md made checkable. A slide that
# breaks one is two slides; "allowLong": true on a slide overrides the word
# limits when there is truly no other way.
COMMON = {"type", "tone", "bg", "transition", "notes", "hold", "id", "allowLong"}
TONES = {"dark", "light", "accent"}
BGS = {"plain", "aurora", "grid", "contour", "halftone", "rays", "field"}
TRANSITIONS = {"cut", "fade", "ink", "wipe", "iris", "blinds", "pixel", "split"}
TYPES = {
    "boring":    {"req": set(), "opt": {"title", "bullets", "then"}},
    "title":     {"req": {"title"}, "opt": {"kicker", "highlight", "sub", "meta"}},
    "section":   {"req": {"title"}, "opt": {"number", "highlight", "sub"}},
    "statement": {"req": {"text"}, "opt": {"kicker", "highlight", "then", "by", "source"}},
    "number":    {"req": {"value", "label"}, "opt": {"kicker", "context", "source"}},
    "bars":      {"req": {"title", "items"}, "opt": {"kicker", "highlight", "prefix", "suffix", "layout", "callout", "source"}},
    "line":      {"req": {"title", "points"}, "opt": {"kicker", "highlight", "prefix", "suffix", "zero", "callout", "source"}},
    "compare":   {"req": {"title", "left", "right"}, "opt": {"kicker", "highlight", "source"}},
    "steps":     {"req": {"title", "steps"}, "opt": {"kicker", "highlight", "build", "source"}},
    "list":      {"req": {"title", "items"}, "opt": {"kicker", "highlight", "build", "source"}},
    "grid":      {"req": {"title", "cells"}, "opt": {"kicker", "highlight", "source"}},
    "table":     {"req": {"title", "columns", "rows"}, "opt": {"kicker", "highlight", "highlightRow", "source"}},
    "range":     {"req": {"title", "items"}, "opt": {"kicker", "highlight", "prefix", "suffix", "marker", "callout", "source"}},
    "quote":     {"req": {"text"}, "opt": {"highlight", "by", "role"}},
    "image":     {"req": {"src", "alt"}, "opt": {"title", "caption", "fit", "source"}},
    "end":       {"req": set(), "opt": {"kicker", "title", "highlight", "sub", "contact"}},
    # spectacle: particles and 3D (each falls back to number / bars without WebGL)
    "swarm":     {"req": {"value", "label"}, "opt": {"kicker", "context", "source"}},
    "dots":      {"req": {"count", "label"}, "opt": {"total", "kicker", "context", "source"}},
    "tower":     {"req": {"title", "items"}, "opt": {"kicker", "highlight", "prefix", "suffix", "callout", "source"}},
}
WORDS = {  # field: max words
    "title": 12, "text": 18, "sub": 26, "then": 26, "label": 14, "context": 30, "callout": 26,
    "caption": 22, "kicker": 5,
}
WORDS_BY_TYPE = {("title", "title"): 10, ("section", "title"): 6, ("quote", "text"): 36, ("end", "title"): 6}
THEME_KEYS = {"ink", "paper", "accent", "accent2", "accentOnLight", "accent2OnLight", "display"}
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def words(s) -> int:
    return len(str(s).split())


def is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def validate(deck: dict, base: Path) -> tuple[list[str], list[str]]:
    errs, warns = [], []
    if not isinstance(deck, dict):
        return ["deck.json must be an object with \"slides\""], []
    for k in deck:
        if k not in {"title", "theme", "slides", "author", "date"}:
            errs.append(f"deck: unknown key \"{k}\"")
    th = deck.get("theme", {})
    for k, v in th.items():
        if k not in THEME_KEYS:
            errs.append(f"theme: unknown key \"{k}\" (allowed: {', '.join(sorted(THEME_KEYS))})")
        elif k == "display":
            if v not in {"serif", "grotesk", "sans"}:
                errs.append("theme.display must be serif, grotesk or sans")
        elif not HEX.match(str(v)):
            errs.append(f"theme.{k} must be a colour like #1a2b3c")
    slides = deck.get("slides")
    if not isinstance(slides, list) or not slides:
        return errs + ["deck: \"slides\" must be a non-empty list"], warns
    shows = [n for n, s in enumerate(slides, 1) if isinstance(s, dict) and s.get("type") in ("swarm", "tower", "dots")]
    if sum(1 for s in slides if isinstance(s, dict) and s.get("type") == "swarm") > 1:
        errs.append("deck: more than one swarm; it is for the one number that matters")
    for a, b2 in zip(shows, shows[1:]):
        if b2 == a + 1:
            warns.append(f"slides {a} and {b2} are both showpieces; put a calm slide between them")
    if len(slides) > 24:
        warns.append(f"{len(slides)} slides: a talk that moves is usually 8 to 18. Cut, or split into two decks.")

    for n, s in enumerate(slides, 1):
        at = f"slide {n}"
        if not isinstance(s, dict):
            errs.append(f"{at}: must be an object"); continue
        t = s.get("type")
        if t not in TYPES:
            errs.append(f"{at}: type \"{t}\" is not one of {', '.join(TYPES)}"); continue
        at = f"slide {n} ({t})"
        spec = TYPES[t]
        for k in s:
            if k not in COMMON | spec["req"] | spec["opt"]:
                errs.append(f"{at}: unknown field \"{k}\" (this type takes {', '.join(sorted(spec['req'] | spec['opt']))})")
        for k in spec["req"]:
            if s.get(k) in (None, "", []):
                errs.append(f"{at}: needs \"{k}\"")
        if t == "boring" and n != 1:
            errs.append(f"{at}: the boring opener only works as slide 1")
        if "tone" in s and s["tone"] not in TONES:
            errs.append(f"{at}: tone must be dark, light or accent")
        if "bg" in s and s["bg"] not in BGS:
            errs.append(f"{at}: bg must be one of {', '.join(sorted(BGS))}")
        if "transition" in s and s["transition"] not in TRANSITIONS:
            errs.append(f"{at}: transition must be one of {', '.join(sorted(TRANSITIONS))}")
        if not s.get("notes") and t != "boring":
            warns.append(f"{at}: no speaker notes")
        long_ok = s.get("allowLong") is True
        for k, lim in WORDS.items():
            lim = WORDS_BY_TYPE.get((t, k), lim)
            if isinstance(s.get(k), str) and words(s[k]) > lim and not long_ok:
                errs.append(f"{at}: \"{k}\" is {words(s[k])} words; the limit is {lim}. Say less, or make it two slides.")
        hl = s.get("highlight")
        if hl:
            src = s.get("title") or s.get("text") or ""
            if str(hl).lower() not in str(src).lower():
                errs.append(f"{at}: highlight \"{hl}\" is not in the {'title' if 'title' in s else 'text'}")

        def items_check(key, lo, hi, each=None):
            v = s.get(key)
            if v is None:
                return []
            if not isinstance(v, list) or not lo <= len(v) <= hi:
                errs.append(f"{at}: \"{key}\" needs {lo} to {hi} entries (has {len(v) if isinstance(v, list) else 'none'})")
                return []
            for i, it in enumerate(v, 1):
                if each:
                    each(i, it)
            return v

        if t == "boring":
            items_check("bullets", 1, 6)
        if t == "number" and len(str(s.get("value", ""))) > 9:
            errs.append(f"{at}: value \"{s['value']}\" is too long for a big number (9 characters at most, e.g. \"$4.2M\")")
        if t == "bars":
            def bar(i, it):
                if not isinstance(it, dict) or "label" not in it or not is_num(it.get("value")):
                    errs.append(f"{at}: item {i} needs a \"label\" and a numeric \"value\"")
                elif it["value"] < 0:
                    errs.append(f"{at}: item {i}: bars start at zero; use a line or table for negative values")
                for k in (it if isinstance(it, dict) else {}):
                    if k not in {"label", "value", "highlight"}:
                        errs.append(f"{at}: item {i}: unknown field \"{k}\"")
            items_check("items", 2, 8, bar)
            if s.get("layout") not in (None, "rows", "columns"):
                errs.append(f"{at}: layout must be rows or columns")
            if s.get("callout") and not any(isinstance(i, dict) and i.get("highlight") for i in s.get("items", [])):
                warns.append(f"{at}: a callout usually points at a highlighted bar; none is highlighted")
        if t == "swarm" and len(str(s.get("value", ""))) > 6:
            errs.append(f"{at}: swarm value \"{s['value']}\" is over 6 characters; particles need a short figure like \"78%\" or \"$1.4M\"")
        if t == "dots":
            tot, cnt = s.get("total", 100), s.get("count")
            if not isinstance(tot, int) or not 10 <= tot <= 400:
                errs.append(f"{at}: total must be a whole number from 10 to 400 (100 reads best)")
            elif not isinstance(cnt, int) or not 0 <= cnt <= tot:
                errs.append(f"{at}: count must be a whole number from 0 to total ({tot})")
        if t == "tower":
            def tw(i, it):
                if not isinstance(it, dict) or "label" not in it or not is_num(it.get("value")) or it.get("value", -1) < 0:
                    errs.append(f"{at}: item {i} needs a \"label\" and a numeric \"value\" of zero or more")
                elif len(str(it["label"])) > 16:
                    errs.append(f"{at}: item {i} label is over 16 characters; it sits under a tower")
            items_check("items", 2, 7, tw)
            if s.get("callout") and not any(isinstance(i, dict) and i.get("highlight") for i in s.get("items", [])):
                warns.append(f"{at}: a callout usually points at a highlighted tower; none is highlighted")
        if t == "line":
            def pt(i, it):
                if not isinstance(it, dict) or "label" not in it or not is_num(it.get("value")):
                    errs.append(f"{at}: point {i} needs a \"label\" and a numeric \"value\"")
            pts = items_check("points", 3, 24, pt)
            c = s.get("callout")
            if c is not None:
                if not isinstance(c, dict) or not isinstance(c.get("at"), int) or not c.get("text"):
                    errs.append(f"{at}: callout is {{\"at\": <point index from 0>, \"text\": \"...\"}}")
                elif not 0 <= c["at"] < len(pts):
                    errs.append(f"{at}: callout.at {c['at']} is not a point (0 to {len(pts) - 1})")
                elif words(c["text"]) > WORDS["callout"] and not long_ok:
                    errs.append(f"{at}: callout is {words(c['text'])} words; the limit is {WORDS['callout']}")
        if t == "compare":
            for side in ("left", "right"):
                v = s.get(side)
                if v is None:
                    continue
                if not isinstance(v, dict) or not v.get("label") or not isinstance(v.get("points"), list):
                    errs.append(f"{at}: \"{side}\" is {{\"label\": \"...\", \"points\": [\"...\"]}}"); continue
                if not 1 <= len(v["points"]) <= 4:
                    errs.append(f"{at}: {side} has {len(v['points'])} points; 1 to 4")
                for p in v["points"]:
                    if words(p) > 12 and not long_ok:
                        errs.append(f"{at}: {side} point \"{str(p)[:40]}...\" is over 12 words")
        if t == "steps":
            def step(i, it):
                if not isinstance(it, dict) or not it.get("title"):
                    errs.append(f"{at}: step {i} needs a \"title\""); return
                if words(it["title"]) > 5 and not long_ok:
                    errs.append(f"{at}: step {i} title is over 5 words")
                if words(it.get("text", "")) > 16 and not long_ok:
                    errs.append(f"{at}: step {i} text is over 16 words")
            items_check("steps", 2, 5, step)
        if t == "list":
            def li(i, it):
                text = it if isinstance(it, str) else it.get("text") if isinstance(it, dict) else None
                if not text:
                    errs.append(f"{at}: item {i} must be text or {{\"text\", \"detail\"}}"); return
                if words(text) > 10 and not long_ok:
                    errs.append(f"{at}: item {i} is {words(text)} words; 10 at most (put the rest in \"detail\")")
                if isinstance(it, dict) and words(it.get("detail", "")) > 18 and not long_ok:
                    errs.append(f"{at}: item {i} detail is over 18 words")
            items_check("items", 2, 5, li)
        if t in ("list", "steps") and s.get("build") not in (None, "each", "all"):
            errs.append(f"{at}: build must be each or all")
        if t == "grid":
            def cell(i, it):
                if not isinstance(it, dict) or not it.get("title"):
                    errs.append(f"{at}: cell {i} needs a \"title\""); return
                if "value" in it and len(str(it["value"])) > 8:
                    errs.append(f"{at}: cell {i} value is over 8 characters")
                if words(it.get("text", "")) > 18 and not long_ok:
                    errs.append(f"{at}: cell {i} text is over 18 words")
            items_check("cells", 2, 6, cell)
        if t == "range":
            def rg(i, it):
                if not isinstance(it, dict) or not it.get("label") or not is_num(it.get("low")) or not is_num(it.get("high")):
                    errs.append(f"{at}: item {i} needs a \"label\" and numeric \"low\" and \"high\""); return
                if it["low"] > it["high"]:
                    errs.append(f"{at}: item {i}: low is above high")
                if len(str(it["label"])) > 40:
                    errs.append(f"{at}: item {i} label is over 40 characters")
                for k in it:
                    if k not in {"label", "low", "high", "highlight"}:
                        errs.append(f"{at}: item {i}: unknown field \"{k}\"")
            items_check("items", 1, 6, rg)
            m = s.get("marker")
            if m is not None and (not isinstance(m, dict) or not is_num(m.get("value")) or set(m) - {"value", "label"}):
                errs.append(f"{at}: marker is {{\"value\": <number>, \"label\": \"Concluded value\"}}")
        if t == "table":
            cols = items_check("columns", 2, 5)
            def row(i, it):
                if not isinstance(it, list) or len(it) != len(cols):
                    errs.append(f"{at}: row {i} needs {len(cols)} cells")
            items_check("rows", 1, 7, row)
            hr = s.get("highlightRow")
            if hr is not None and not (isinstance(hr, int) and 0 <= hr < len(s.get("rows") or [])):
                errs.append(f"{at}: highlightRow is a row index from 0")
        if t == "image":
            src = s.get("src")
            if src and not str(src).startswith("data:"):
                p = (base / src).resolve()
                if not p.is_file():
                    errs.append(f"{at}: image not found: {src}")
                elif p.stat().st_size > 6_000_000:
                    errs.append(f"{at}: {src} is over 6 MB; export it smaller (2400 px wide is plenty)")
            if s.get("fit") not in (None, "cover", "contain"):
                errs.append(f"{at}: fit must be cover or contain")
    return errs, warns


# ---------------------------------------------------------------- build
def data_uri(path: Path, mime: str | None = None) -> str:
    mime = mime or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode()}"


def font_css() -> str:
    out = []
    for fam, file, wght, style in FONTS:
        out.append(f"@font-face{{font-family:'{fam}';src:url({data_uri(ENGINE / 'fonts' / file, 'font/woff2')}) format('woff2');"
                   f"font-weight:{wght};font-style:{style};font-display:block}}")
    return "\n".join(out)


def load_deck(deck_path: Path) -> dict:
    deck = json.loads(deck_path.read_text(encoding="utf-8"))
    th = deck.get("theme") if isinstance(deck, dict) else None
    if isinstance(th, str):  # a shared theme file, so every deck uses the firm's colours
        tp = (deck_path.parent / th).resolve()
        if not tp.is_file():
            sys.exit(f"theme file not found: {th}")
        deck["theme"] = json.loads(tp.read_text(encoding="utf-8"))
    return deck


STARTER = {
    "title": "New deck",
    "theme": {"ink": "#0c0e11", "paper": "#f2eee6", "accent": "#3fe0ad", "accent2": "#7aa7ff", "display": "serif"},
    "slides": [
        {"type": "title", "kicker": "Team · Month 2026", "title": "The headline of the talk, as a sentence.",
         "sub": "One line on what this is and who it is for.", "notes": "What you say while this is up."},
        {"type": "statement", "text": "The one thing the room should remember.", "highlight": "one thing",
         "notes": "Say it plainly."},
        {"type": "end", "title": "Questions?", "notes": "Leave this up during questions."},
    ],
}


def new(folder: Path) -> int:
    folder.mkdir(parents=True, exist_ok=True)
    p = folder / "deck.json"
    if p.exists():
        sys.exit(f"{p} already exists")
    p.write_text(json.dumps(STARTER, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"started {p}")
    return 0


def build(deck_path: Path, out: Path | None = None) -> Path:
    deck = load_deck(deck_path)
    errs, warns = validate(deck, deck_path.parent)
    for w in warns:
        print(f"  note: {w}")
    if errs:
        print(f"\n{len(errs)} problem(s) in {deck_path}:", file=sys.stderr)
        for e in errs:
            print(f"  - {e}", file=sys.stderr)
        sys.exit(1)
    for s in deck["slides"]:
        if s.get("type") == "image" and not str(s["src"]).startswith("data:"):
            s["src"] = data_uri((deck_path.parent / s["src"]).resolve())
    data = json.dumps(deck, ensure_ascii=True).replace("</", "<\\/")
    page = (
        "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        f"<title>{html.escape(deck.get('title', 'Deck'))}</title>"
        f"<style>{font_css()}\n{(ENGINE / 'deck.css').read_text(encoding='utf-8')}</style></head>"
        "<body><canvas id=\"bg\"></canvas><canvas id=\"scene\"></canvas><div id=\"stage\"></div><canvas id=\"fx\"></canvas>"
        f"<script>window.DECK={data};</script>"
        f"<script>{(ENGINE / 'deck.js').read_text(encoding='utf-8')}</script>"
        "</body></html>\n"
    )
    out = out or deck_path.with_suffix(".html")
    out.write_text(page, encoding="utf-8")
    print(f"built {out}  ({len(deck['slides'])} slides, {out.stat().st_size / 1e6:.1f} MB)")
    spoken = sum(words(n) for s in deck["slides"] for n in (s.get("notes") if isinstance(s.get("notes"), list) else [s.get("notes") or ""]))
    steps = sum(max(1, len(s["notes"])) if isinstance(s.get("notes"), list) else 1 for s in deck["slides"])
    # notes at about 130 spoken words a minute, plus a few seconds for each step to play
    print(f"talk time from the notes: about {round(spoken / 130 + steps * 3 / 60)} min ({spoken} words, {steps} steps)")
    return out


# ---------------------------------------------------------------- browser
def find_browser() -> str:
    env = os.environ.get("DECK_BROWSER")
    if env:
        return env
    cands = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ]
    for c in cands:
        if Path(c).is_file():
            return c
    for name in ("msedge", "microsoft-edge", "google-chrome", "chromium", "chrome"):
        p = shutil.which(name)
        if p:
            return p
    sys.exit("No Edge or Chrome found. Set DECK_BROWSER to a browser's full path.")


def headless(args: list[str], url: str, timeout: int = 90) -> subprocess.CompletedProcess:
    # A fresh profile per run: without it, headless attaches to the Edge you
    # already have open and does nothing.
    with tempfile.TemporaryDirectory(prefix="deck-") as prof:
        cmd = [find_browser(), "--headless=new", "--no-first-run", "--no-default-browser-check",
               "--disable-extensions", f"--user-data-dir={prof}", "--enable-unsafe-swiftshader",
               "--use-angle=swiftshader", "--hide-scrollbars", *args, url]
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, encoding="utf-8", errors="replace")


def audit(html_path: Path) -> dict | None:
    r = headless(["--window-size=1920,1080", "--virtual-time-budget=6000", "--dump-dom"], html_path.resolve().as_uri() + "?audit")
    m = re.search(r'<pre id="audit">(.*?)</pre>', r.stdout, re.S)
    if not m:
        print("audit did not run. Browser said:\n" + (r.stderr[-2000:] or r.stdout[-2000:]))
        return None
    return json.loads(html.unescape(m.group(1)))


def check(html_path: Path, frames: bool = False) -> int:
    uri = html_path.resolve().as_uri()
    rep = audit(html_path)
    if rep is None:
        return 1
    shots = html_path.resolve().parent / "shots"
    shutil.rmtree(shots, ignore_errors=True)
    shots.mkdir()
    jobs = [(i, None) for i in range(1, rep["slides"] + 1)]
    if frames:  # the first step 0.5 s and 1.5 s in: is the motion going where it should?
        jobs += [(i, at) for i in range(1, rep["slides"] + 1) for at in (0.5, 1.5)]
    def shoot(job):
        i, at = job
        name = f"{i:02d}.png" if at is None else f"{i:02d}-at{at}.png"
        q = f"?shot={i}" if at is None else f"?shot={i}.1&at={at}"
        headless(["--window-size=1920,1080", "--virtual-time-budget=6000", f"--screenshot={shots / name}"], uri + q)
        return name
    with cf.ThreadPoolExecutor(max_workers=4) as ex:
        names = list(ex.map(shoot, jobs))
    tiles = "".join(f'<figure><img src="{n}"><figcaption>{n[:-4]}</figcaption></figure>' for n in sorted(names) if (shots / n).exists())
    (shots / "index.html").write_text(
        "<!doctype html><meta charset=utf-8><title>Contact sheet</title><style>body{margin:0;background:#111;color:#aaa;"
        "font:13px monospace;padding:20px}main{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}"
        "img{width:100%;display:block;border-radius:4px}figure{margin:0}</style><main>" + tiles + "</main>", encoding="utf-8")
    missing = [n for n in names if not (shots / n).exists()]
    print(f"screenshots: {shots}  (contact sheet: {shots / 'index.html'})")
    if not rep.get("webgl"):
        print("  note: WebGL was not available in the headless browser; backgrounds were drawn flat")
    if missing:
        print(f"  {len(missing)} screenshot(s) failed: {', '.join(missing)}")
    if rep["problems"]:
        print(f"{len(rep['problems'])} layout problem(s):")
        for p in rep["problems"]:
            print(f"  - slide {p['slide']}: {p['problem']}")
        return 1
    print("layout: no text runs off a slide, and every heading fits")
    return 1 if missing else 0


def pdf(html_path: Path) -> Path:
    out = html_path.resolve().with_suffix(".pdf")
    headless(["--virtual-time-budget=15000", "--no-pdf-header-footer", f"--print-to-pdf={out}"],
             html_path.resolve().as_uri() + "?print", timeout=180)
    if not out.exists():
        sys.exit("PDF was not written; open the deck with ?print on the end and print to PDF by hand.")
    print(f"pdf: {out}  ({out.stat().st_size / 1e6:.1f} MB)")
    return out


def pptx(html_path: Path, title: str = "Deck") -> Path | None:
    """A PowerPoint version: each step of each slide rendered, then laid up as click-in fades."""
    import export_pptx
    rep = audit(html_path)
    if rep is None:
        return None
    uri, out = html_path.resolve().as_uri(), html_path.resolve().with_suffix(".pptx")
    with tempfile.TemporaryDirectory(prefix="deck-pptx-") as tmp:
        jobs = [(i, b) for i, s in enumerate(rep["info"], 1) for b in range(1, s["beats"] + 1)]
        def shoot(job):   # JPEG, not PNG: a 16-slide deck is a few MB instead of 50
            i, b = job
            f = Path(tmp) / f"{i:02d}-{b}.jpeg"
            headless(["--window-size=1920,1080", "--virtual-time-budget=6000", f"--screenshot={f}"], uri + f"?shot={i}.{b}")
            return f
        with cf.ThreadPoolExecutor(max_workers=4) as ex:
            files = list(ex.map(shoot, jobs))
        missing = [f.name for f in files if not f.exists()]
        if missing:
            print(f"pptx not written: {len(missing)} screenshot(s) failed ({', '.join(missing)})")
            return None
        slides = [{"images": [Path(tmp) / f"{i:02d}-{b}.jpeg" for b in range(1, s["beats"] + 1)],
                   "notes": s["notes"], "title": s["title"], "fade": i > 1} for i, s in enumerate(rep["info"], 1)]
        export_pptx.write(out, slides, title)
    print(f"pptx: {out}  ({out.stat().st_size / 1e6:.1f} MB, {len(slides)} slides, {len(jobs) - len(slides)} click steps)")
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("deck", type=Path, help="path to a deck.json (or, with --new, a folder)")
    ap.add_argument("-o", "--out", type=Path, help="output .html (default: next to deck.json)")
    ap.add_argument("--check", action="store_true", help="screenshot every slide and audit the layout")
    ap.add_argument("--frames", action="store_true", help="with --check, also shoot each slide 0.5 s and 1.5 s into its animation")
    ap.add_argument("--pdf", action="store_true", help="also save a PDF")
    ap.add_argument("--pptx", action="store_true", help="also save a PowerPoint file (each step a click)")
    ap.add_argument("--new", action="store_true", help="start a deck in the given folder")
    ap.add_argument("--validate", action="store_true", help="only check deck.json against the rules")
    a = ap.parse_args(argv)
    if a.new:
        return new(a.deck)
    if a.validate:
        deck = load_deck(a.deck)
        errs, warns = validate(deck, a.deck.parent)
        for w in warns:
            print(f"  note: {w}")
        for e in errs:
            print(f"  - {e}")
        print("ok" if not errs else f"{len(errs)} problem(s)")
        return 1 if errs else 0
    out = build(a.deck, a.out)
    rc = 0
    if a.check:
        rc = check(out, a.frames)
    if a.pdf:
        pdf(out)
    if a.pptx:
        first = next((s for s in load_deck(a.deck)["slides"] if s.get("type") == "title"), {})
        if pptx(out, str(first.get("title") or a.deck.parent.name)) is None:
            rc = 1
    return rc


if __name__ == "__main__":
    sys.exit(main())
