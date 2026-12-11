"""Checks that the web app's rules still match the iPhone app's.

The phrase data is shared (both read phrasebook.json), but a few small lists
live in code: allergen groups, search words, which lines go on the card, the
emergency phrase order, dial codes. web/js/logic.js copies them from the Swift
files. This test reads both sides as text and fails if they drift apart, the
way a SQL test might compare two tables with EXCEPT.

If it fails, change the web copy (or the Swift copy) so both say the same.
Run: python3 -m unittest discover tools
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODELS = ROOT / "AllergyApp" / "AllergyApp" / "Models"
VIEWS = ROOT / "AllergyApp" / "AllergyApp" / "Views"
LOGIC_JS = ROOT / "web" / "js" / "logic.js"
PHRASEBOOK = ROOT / "AllergyApp" / "AllergyApp" / "Resources" / "phrasebook.json"

QUOTED = re.compile(r'"((?:[^"\\]|\\.)*)"')
PHRASE_ID = re.compile(r'"([a-z_]+\.[a-z_]+)"')


def between(text: str, start: str, end: str) -> str:
    """The text after the first `start` and before the next `end`."""
    i = text.index(start) + len(start)
    return text[i:text.index(end, i)]


def swift(name: str) -> str:
    folder = VIEWS if name.endswith("View.swift") else MODELS
    return (folder / name).read_text(encoding="utf-8")


JS = LOGIC_JS.read_text(encoding="utf-8")


class WebMatchesSwift(unittest.TestCase):
    def test_allergen_groups(self):
        s = between(swift("AllergenGroups.swift"), "static let all", "static let searchTerms")
        j = between(JS, "export const allergenGroups", "export const searchTerms")
        for pattern in (r'id: "([^"]+)"', r'title: "([^"]+)"', r'"(allergen\.[a-z_]+)"'):
            self.assertEqual(re.findall(pattern, s), re.findall(pattern, j), pattern)

    def test_search_terms(self):
        s = between(swift("AllergenGroups.swift"), "static let searchTerms", "static func search")
        j = between(JS, "export const searchTerms", "/** Lower case")
        self.assertEqual(QUOTED.findall(s), QUOTED.findall(j))

    def test_card_builder_lines(self):
        s = swift("CardBuilder.swift")
        j = between(JS, "// --------------------------------------------------------------- CardBuilder",
                    "// ----------------------------------------------------------- AllergenGroups")
        self.assertEqual(QUOTED.findall(between(s, "crossContactIDs = [", "]")),
                         QUOTED.findall(between(j, "crossContactIDs = [", "]")))
        self.assertEqual(sorted(set(PHRASE_ID.findall(s))), sorted(set(PHRASE_ID.findall(j))))
        # Section ids and titles, in order.
        self.assertEqual(re.findall(r'Section\(id: "([^"]+)", title: "([^"]+)"', s),
                         re.findall(r'id: "([^"]+)",\s*title: "([^"]+)"', j))

    def test_short_name_markers(self):
        s = between(swift("MyCardView.swift"), "static func shortName", "return name")
        j = between(JS, "export function shortName", "return name")
        self.assertEqual(QUOTED.findall(s), QUOTED.findall(j))

    def test_severity(self):
        s = between(swift("AllergyProfile.swift"), "enum Severity", "\n}\n")
        j = between(JS, "export const Severity", "export const severityCases")
        self.assertEqual(QUOTED.findall(between(s, "var label", "var introPhraseIDs")),
                         re.findall(r'label: "([^"]+)"', j))
        self.assertEqual(PHRASE_ID.findall(s.split("var introPhraseIDs")[1]),
                         PHRASE_ID.findall(j))
        self.assertEqual(re.findall(r"case (\w+)\n", s), re.findall(r"^  (\w+): \{", j, re.M))

    def test_profile_fields(self):
        s = between(swift("AllergyProfile.swift"), "final class AllergyProfile", "init()")
        j = between(JS, "export function newProfile", "}\n")
        self.assertEqual(re.findall(r"var (\w+):", s), re.findall(r"^\s+(\w+):", j, re.M))

    def test_emergency_phrases(self):
        s = between(swift("EmergencyView.swift"), "static let phraseIDs = [", "]")
        j = between(JS, "export const emergencyPhraseIDs = [", "]")
        self.assertEqual(QUOTED.findall(s), QUOTED.findall(j))

    def test_answer_tones(self):
        s = between(swift("ConversationView.swift"), "tone: [String: Color] = [", "]")
        j = between(JS, "export const answerTone = {", "}")
        pairs_s = re.findall(r'"([^"]+)": \.(\w+)', s)
        pairs_j = re.findall(r'"([^"]+)": "(\w+)"', j)
        self.assertEqual(pairs_s, pairs_j)

    def test_dial_codes(self):
        s = between(swift("DialCodes.swift"), "static let table", "]\n}")
        j = between(JS, "export const dialTable = {", "};")
        pair = r'"([A-Z]{2})": "(\+\d+)"'
        self.assertEqual(re.findall(pair, s), re.findall(pair, j))
        self.assertIn('["IT", "SM", "VA"]', swift("DialCodes.swift"))
        self.assertIn('["IT", "SM", "VA"]', JS)


class WebPhraseIDsExist(unittest.TestCase):
    """Every phrase id the web code names must exist in phrasebook.json."""

    def test_ids_exist(self):
        book = json.loads(PHRASEBOOK.read_text(encoding="utf-8"))
        known = {p["id"] for p in book["phrases"]}
        app_js = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
        named = set(PHRASE_ID.findall(JS)) | set(PHRASE_ID.findall(app_js))
        # Only ids from phrase categories; ignores things like file names.
        categories = {p["category"] for p in book["phrases"]}
        named = {i for i in named if i.split(".")[0] in categories}
        self.assertFalse(named - known, f"unknown phrase ids in web code: {sorted(named - known)}")


if __name__ == "__main__":
    unittest.main()
