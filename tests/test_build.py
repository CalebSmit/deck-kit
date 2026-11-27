"""The build refuses decks that break the rules, and builds the ones that don't."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

EXAMPLE = ROOT / "decks" / "example" / "deck.json"


def errs(deck):
    return build.validate(deck, ROOT)[0]


def one(slide):
    return errs({"slides": [slide]})


class Rules(unittest.TestCase):
    def test_the_example_deck_passes(self):
        e, _ = build.validate(json.loads(EXAMPLE.read_text(encoding="utf-8")), EXAMPLE.parent)
        self.assertEqual(e, [])

    def test_every_type_is_documented(self):
        doc = (ROOT / "docs" / "SLIDES.md").read_text(encoding="utf-8")
        for t in build.TYPES:
            self.assertRegex(doc, rf"\n## {t}[ \n]", t)

    def test_unknown_type_and_field_are_caught(self):
        self.assertTrue(any("not one of" in e for e in one({"type": "pie", "title": "x"})))
        self.assertTrue(any('unknown field "titel"' in e for e in one({"type": "title", "titel": "x", "title": "y"})))

    def test_too_many_words_is_refused_unless_allowed(self):
        long = " ".join(["word"] * 25)
        self.assertTrue(any("limit is 18" in e for e in one({"type": "statement", "text": long})))
        self.assertEqual(one({"type": "statement", "text": long, "allowLong": True, "notes": "n"}), [])

    def test_highlight_must_be_in_the_title(self):
        self.assertTrue(any("highlight" in e for e in one({"type": "title", "title": "Q3 in one picture", "highlight": "Q4"})))
        self.assertEqual(one({"type": "title", "title": "Q3 in one picture", "highlight": "one PICTURE", "notes": "n"}), [])

    def test_bars_need_numbers_and_start_at_zero(self):
        self.assertTrue(one({"type": "bars", "title": "t", "items": [{"label": "a", "value": "5"}, {"label": "b", "value": 3}]}))
        self.assertTrue(any("start at zero" in e for e in
                            one({"type": "bars", "title": "t", "items": [{"label": "a", "value": -5}, {"label": "b", "value": 3}]})))
        self.assertTrue(any("2 to 8" in e for e in one({"type": "bars", "title": "t", "items": [{"label": "a", "value": 1}] * 9})))

    def test_line_callout_must_point_at_a_point(self):
        pts = [{"label": str(i), "value": i} for i in range(4)]
        self.assertTrue(any("not a point" in e for e in one({"type": "line", "title": "t", "points": pts, "callout": {"at": 9, "text": "x"}})))

    def test_table_rows_match_columns(self):
        self.assertTrue(any("needs 3 cells" in e for e in one({"type": "table", "title": "t", "columns": ["a", "b", "c"], "rows": [["1", "2"]]})))

    def test_boring_opener_only_first(self):
        d = {"slides": [{"type": "title", "title": "x"}, {"type": "boring"}]}
        self.assertTrue(any("only works as slide 1" in e for e in errs(d)))

    def test_theme_colours_are_checked(self):
        self.assertTrue(any("colour" in e for e in errs({"theme": {"accent": "green"}, "slides": [{"type": "end"}]})))

    def test_showpieces_are_checked(self):
        self.assertTrue(any("over 6 characters" in e for e in one({"type": "swarm", "value": "$1,412,387", "label": "x"})))
        self.assertTrue(any("count must be" in e for e in one({"type": "dots", "count": 120, "total": 100, "label": "x"})))
        self.assertTrue(any("2 to 7" in e for e in one({"type": "tower", "title": "t", "items": [{"label": "a", "value": 1}] * 8})))
        two = {"slides": [{"type": "swarm", "value": "1", "label": "x"}, {"type": "swarm", "value": "2", "label": "y"}]}
        self.assertTrue(any("more than one swarm" in e for e in errs(two)))
        self.assertTrue(any("both showpieces" in w for w in build.validate(two, ROOT)[1]))

    def test_range_needs_low_below_high(self):
        self.assertTrue(any("low is above high" in e for e in one({"type": "range", "title": "t", "items": [{"label": "a", "low": 9, "high": 3}]})))
        self.assertTrue(any("marker is" in e for e in one({"type": "range", "title": "t", "items": [{"label": "a", "low": 1, "high": 3}], "marker": 2})))

    def test_missing_image_is_caught(self):
        self.assertTrue(any("not found" in e for e in one({"type": "image", "src": "nope.png", "alt": "x"})))


class Build(unittest.TestCase):
    def test_builds_one_self_contained_file(self):
        with tempfile.TemporaryDirectory() as d:
            out = build.build(EXAMPLE, Path(d) / "deck.html")
            html = out.read_text(encoding="utf-8")
            self.assertIn("window.DECK=", html)
            self.assertIn("font/woff2;base64,", html)
            self.assertNotIn("https://", html.split("window.DECK=")[0])  # nothing fetched from the network

    def test_deck_text_cannot_close_the_script(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "deck.json"
            p.write_text(json.dumps({"slides": [{"type": "statement", "text": "a </script><b>x", "notes": "n"}]}), encoding="utf-8")
            html = build.build(p).read_text(encoding="utf-8")
            self.assertNotIn("a </script>", html)

    def test_theme_from_a_file(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "firm.json").write_text('{"accent": "#c8a24a"}', encoding="utf-8")
            p = Path(d) / "x" / "deck.json"
            p.parent.mkdir()
            p.write_text(json.dumps({"theme": "../firm.json", "slides": [{"type": "end", "notes": "n"}]}), encoding="utf-8")
            self.assertIn("#c8a24a", build.build(p).read_text(encoding="utf-8"))

    def test_pptx_parts_are_well_formed(self):
        # PowerPoint offers to "repair" a file with one bad part; every part must parse, and
        # every relationship must point at a part that exists.
        import base64
        import posixpath
        import zipfile
        import xml.etree.ElementTree as ET
        import export_pptx
        png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
        with tempfile.TemporaryDirectory() as d:
            img = Path(d) / "a.png"
            img.write_bytes(png)
            out = export_pptx.write(Path(d) / "t.pptx", [
                {"images": [img], "notes": ["Say <this> & that"], "title": "One"},
                {"images": [img, img, img], "notes": ["a", "b", "c"], "title": 'Two "steps"'}])
            with zipfile.ZipFile(out) as z:
                parts = {n: z.read(n) for n in z.namelist()}
            names = set(parts)
            for n in names:
                if n.endswith((".xml", ".rels")):
                    root = ET.fromstring(parts[n])
                    if n.endswith(".rels"):
                        base = posixpath.dirname(posixpath.dirname(n))
                        for r in root:
                            self.assertIn(posixpath.normpath(posixpath.join(base, r.get("Target"))), names, n)
            self.assertIn("<a:t>Click 2: </a:t>", parts["ppt/notesSlides/notesSlide2.xml"].decode())
            self.assertEqual(parts["ppt/slides/slide2.xml"].decode().count('filter="fade"'), 2)

    def test_new_writes_a_deck_that_builds(self):
        with tempfile.TemporaryDirectory() as d:
            build.new(Path(d) / "talk")
            self.assertTrue(build.build(Path(d) / "talk" / "deck.json").exists())


if __name__ == "__main__":
    unittest.main()
