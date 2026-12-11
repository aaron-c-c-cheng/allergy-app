// Unit tests for web/js/logic.js, run with: node --test web/tests
// They use the real phrasebook.json, so a data change that breaks the card shows up here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PhraseBook, CardBuilder, shortName, searchAllergens, resolvedGroups, internationalNumber,
  deviceRegion, flagEmoji, fold, isUsable, newProfile,
} from "../js/logic.js";

const json = JSON.parse(readFileSync(new URL("../../AllergyApp/AllergyApp/Resources/phrasebook.json", import.meta.url)));
const book = new PhraseBook(json);

test("English is the source and always reviewed", () => {
  const line = book.line("allergen.peanut", "en");
  assert.equal(line.state, "reviewed");
  assert.equal(line.local, line.english);
  assert.equal(book.isBeta("en"), false);
});

test("a regional locale falls back to its parent", () => {
  // es-MX override files are empty, so every line comes from neutral es.
  const mx = book.line("allergen.peanut", "es-MX");
  const es = book.line("allergen.peanut", "es");
  assert.equal(mx.local, es.local);
  assert.equal(mx.lang, "es");
  assert.notEqual(mx.local, mx.english);
});

test("an untranslated language shows English and is flagged missing", () => {
  const nl = book.line("allergen.peanut", "nl");
  assert.equal(nl.state, "missing");
  assert.equal(nl.local, nl.english);
  assert.equal(nl.lang, "en");
  assert.equal(book.isBeta("nl"), true);
});

test("only human_reviewed counts as reviewed", () => {
  for (const [locale, rows] of Object.entries(json.translations)) {
    for (const [id, t] of Object.entries(rows)) {
      const line = book.line(id, locale);
      assert.equal(line.isBeta, t.status !== "human_reviewed", `${locale} ${id}`);
    }
  }
});

test("card keeps phrase-file order and adds hidden lines per allergen", () => {
  const card = new CardBuilder(book, ["allergen.milk", "allergen.peanut"], "anaphylaxis", "fr");
  const order = book.phrasesIn("allergen").map((p) => p.id);
  assert.deepEqual(card.orderedAllergenIDs, ["allergen.milk", "allergen.peanut"].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  assert.equal(card.hiddenIDs[0], "hidden.all_forms");
  assert.equal(new Set(card.hiddenIDs).size, card.hiddenIDs.length, "no duplicate hidden lines");
  const short = card.shortSections.map((s) => s.id);
  assert.deepEqual(short, ["allergic_to", "allergens", "ask"]);
  const ask = card.shortSections[2].lines.map((l) => l.id);
  assert.deepEqual(ask, ["intro.severe", "intro.life_threatening", "hidden.all_forms", "question.ingredients"]);
  assert.ok(card.kitchenSections.some((s) => s.id === "cross_contact"));
});

test("intolerance skips cross-contact lines", () => {
  const card = new CardBuilder(book, ["allergen.milk"], "intolerance", "de");
  assert.ok(!card.kitchenSections.some((s) => s.id === "cross_contact"));
  assert.deepEqual(card.shortSections[2].lines.map((l) => l.id).slice(0, 1), ["intro.intolerance"]);
});

test("every allergen lands in exactly one group", () => {
  const ids = resolvedGroups(book).flatMap((g) => g.phrases.map((p) => p.id));
  const all = book.phrasesIn("allergen").map((p) => p.id);
  assert.deepEqual([...ids].sort(), [...all].sort());
});

test("search uses synonyms and ignores case and accents", () => {
  assert.ok(searchAllergens("Prawn", book).some((p) => p.id === "allergen.crustaceans"));
  assert.ok(searchAllergens("dairy", book).some((p) => p.id === "allergen.milk"));
  assert.equal(fold("Crème"), "creme");
  assert.deepEqual(searchAllergens("   ", book), []);
});

test("short names for chips", () => {
  assert.equal(shortName("Shellfish such as shrimp, prawns, crab and lobster"), "Shellfish");
  assert.equal(shortName("Milk and all dairy products"), "Milk");
  assert.equal(shortName("Peanuts"), "Peanuts");
});

test("international numbers", () => {
  assert.equal(internationalNumber("GB", "07700 900000"), "+44 7700 900000");
  assert.equal(internationalNumber("IT", "06 1234 5678"), "+39 06 1234 5678");
  assert.equal(internationalNumber("GB", "+1 555 0100"), "+1 555 0100");
  assert.equal(internationalNumber("", "123"), "123");
  assert.equal(internationalNumber("GB", "  "), "");
});

test("device region and flags", () => {
  assert.equal(deviceRegion(["en-GB"]), "GB");
  assert.equal(deviceRegion(["zh-Hant-HK", "en"]), "HK");
  assert.equal(deviceRegion(["en"]), "");
  assert.equal(flagEmoji("CH"), "🇨🇭");
});

test("profile is usable once it has an allergen and a destination", () => {
  const p = newProfile();
  assert.equal(isUsable(p), false);
  Object.assign(p, { allergenIDs: ["allergen.egg"], countryCode: "FR", localeCode: "fr" });
  assert.equal(isUsable(p), true);
});

test("every country's languages exist", () => {
  for (const c of book.countries) for (const l of c.locales) assert.ok(book.locale(l), `${c.code} ${l}`);
});
