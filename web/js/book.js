// The phrasebook and the card logic, ported from the Swift models
// (PhraseBook.swift, CardBuilder.swift, AllergenGroups.swift, AllergyProfile.swift).
// No UI in here. Python analogy: a module of pure functions over one dict.

import { DIAL } from "./dialcodes.js";

let book = null;

export async function loadBook() {
  const res = await fetch("phrasebook.json");
  book = await res.json();
  book.phraseById = new Map(book.phrases.map((p) => [p.id, p]));
  book.localeByCode = new Map(book.locales.map((l) => [l.code, l]));
  book.countryByCode = new Map(book.countries.map((c) => [c.code, c]));
  return book;
}

export const getBook = () => book;
export const phrase = (id) => book.phraseById.get(id);
export const phrasesIn = (category) => book.phrases.filter((p) => p.category === category);
export const country = (code) => book.countryByCode.get(code);
export const languageName = (code) => book.localeByCode.get(code)?.name ?? code;

/**
 * The text to show staff for one phrase in one locale.
 * Walks the fallback chain (es-MX, then es), then falls back to English and
 * says so. It never translates anything on the fly.
 * state: "reviewed" | "unreviewed" (beta) | "missing" (English shown)
 */
export function line(id, localeCode) {
  const english = phrase(id)?.english ?? id;
  if (localeCode === book.sourceLocale) return { id, english, local: english, state: "reviewed" };
  let code = localeCode;
  while (code) {
    const t = book.translations[code]?.[id];
    if (t) return { id, english, local: t.text, state: t.status === "human_reviewed" ? "reviewed" : "unreviewed" };
    code = book.localeByCode.get(code)?.parent;
  }
  return { id, english, local: english, state: "missing" };
}

export const isBetaLine = (l) => l.state !== "reviewed";
export const isBeta = (localeCode) => book.phrases.some((p) => isBetaLine(line(p.id, localeCode)));

// MARK: Severity

export const SEVERITIES = [
  { id: "anaphylaxis", label: "Severe, can be life-threatening", intro: ["intro.severe", "intro.life_threatening"] },
  { id: "severe", label: "Severe, even traces make me ill", intro: ["intro.severe"] },
  { id: "intolerance", label: "Intolerance, not life-threatening", intro: ["intro.intolerance"] },
];
export const severity = (id) => SEVERITIES.find((s) => s.id === id) ?? SEVERITIES[0];

// MARK: Card

const CROSS_CONTACT = [
  "cross_contact.intro", "cross_contact.fryer", "cross_contact.pan",
  "cross_contact.board_knife", "cross_contact.separate", "cross_contact.remove_not_ok",
];

/** Allergens in the phrase file's order, not the order the user tapped them. */
export function orderedAllergens(ids) {
  const chosen = new Set(ids);
  return phrasesIn("allergen").map((p) => p.id).filter((id) => chosen.has(id));
}

export function buildCard(profile) {
  const loc = profile.localeCode;
  const sev = severity(profile.severity);
  const allergens = orderedAllergens(profile.allergenIDs);
  const lines = (ids) => ids.map((id) => line(id, loc));

  const hidden = [];
  for (const a of allergens) for (const h of book.hiddenByAllergen[a] ?? []) if (!hidden.includes(h)) hidden.push(h);

  // What the waiter sees first: who, what, how bad, and one ask.
  const short = {
    intro: line("intro.allergic_to", loc),
    allergens: lines(allergens),
    severity: lines(sev.intro),
    ask: lines(["hidden.all_forms", "question.ingredients"]),
  };
  // The detail for the chef, behind "More for the kitchen".
  const kitchen = [
    { id: "hidden", title: "Hidden ingredients", lines: lines(hidden) },
    ...(sev.id !== "intolerance" ? [{ id: "cross_contact", title: "Kitchen", lines: lines(CROSS_CONTACT) }] : []),
    { id: "thanks", title: "Thanks", lines: lines(["intro.not_preference", "intro.thank_you_care"]) },
  ].filter((s) => s.lines.length);

  const all = [short.intro, ...short.allergens, ...short.severity, ...short.ask, ...kitchen.flatMap((s) => s.lines)];
  return { short, kitchen, all, severity: sev };
}

/** "Shellfish such as shrimp, prawns..." becomes "Shellfish". */
export function shortName(english) {
  let name = english;
  for (const m of [", such as", " such as", " (", " and all"]) {
    const i = name.indexOf(m);
    if (i >= 0) name = name.slice(0, i);
  }
  return name;
}

// MARK: Allergen groups

export const GROUPS = [
  { id: "nuts", title: "Nuts", ids: ["allergen.tree_nuts", "allergen.almond", "allergen.hazelnut", "allergen.walnut", "allergen.cashew", "allergen.pecan", "allergen.brazil_nut", "allergen.pistachio", "allergen.macadamia", "allergen.pine_nut", "allergen.coconut"] },
  { id: "peanuts_legumes", title: "Peanuts and legumes", ids: ["allergen.peanut", "allergen.soy", "allergen.legumes", "allergen.lupin"] },
  { id: "seafood", title: "Fish and seafood", ids: ["allergen.fish", "allergen.crustaceans", "allergen.molluscs"] },
  { id: "dairy_eggs", title: "Milk and eggs", ids: ["allergen.milk", "allergen.egg"] },
  { id: "grains", title: "Grains", ids: ["allergen.gluten", "allergen.wheat", "allergen.buckwheat", "allergen.corn"] },
  { id: "seeds_veg", title: "Seeds and vegetables", ids: ["allergen.sesame", "allergen.mustard", "allergen.celery", "allergen.tomato", "allergen.garlic", "allergen.onion"] },
  { id: "fruit", title: "Fruit", ids: ["allergen.peach", "allergen.apple", "allergen.banana", "allergen.mango", "allergen.kiwi"] },
  { id: "meat", title: "Meat", ids: ["allergen.chicken", "allergen.pork", "allergen.red_meat", "allergen.gelatin"] },
  { id: "other", title: "Other", ids: ["allergen.sulphites", "allergen.msg"] },
];

const SEARCH_TERMS = {
  "allergen.peanut": ["groundnut", "monkey nut", "arachis"],
  "allergen.tree_nuts": ["tree nut"],
  "allergen.pine_nut": ["pignoli", "pinenut"],
  "allergen.milk": ["dairy", "cheese", "butter", "cream", "yoghurt", "yogurt", "lactose", "casein", "whey"],
  "allergen.egg": ["albumin", "mayonnaise"],
  "allergen.fish": ["salmon", "tuna", "cod", "anchovy", "fish sauce"],
  "allergen.crustaceans": ["crayfish", "langoustine", "scampi", "crustacean"],
  "allergen.molluscs": ["shellfish", "scallop", "snail", "calamari", "mollusk", "cuttlefish", "oyster sauce"],
  "allergen.soy": ["soybean", "tofu", "edamame", "miso", "soy sauce"],
  "allergen.gluten": ["coeliac", "celiac", "barley", "rye", "oats"],
  "allergen.wheat": ["flour", "bread", "pasta", "noodles"],
  "allergen.sesame": ["tahini"],
  "allergen.legumes": ["beans", "lentil", "chickpea", "pea"],
  "allergen.lupin": ["lupine"],
  "allergen.corn": ["maize", "polenta"],
  "allergen.celery": ["celeriac"],
  "allergen.buckwheat": ["soba"],
  "allergen.sulphites": ["sulfur", "sulphur", "wine"],
  "allergen.kiwi": ["kiwifruit"],
  "allergen.red_meat": ["beef", "pork", "lamb", "alpha-gal", "gelatine", "mammal"],
  "allergen.peach": ["nectarine", "plum", "apricot", "cherry", "stone fruit"],
  "allergen.onion": ["spring onion", "scallion", "shallot", "leek", "chive"],
  "allergen.chicken": ["poultry"],
  "allergen.pork": ["ham", "bacon", "lard"],
  "allergen.gelatin": ["gelatine", "jelly"],
  "allergen.msg": ["glutamate", "monosodium", "seasoning powder"],
  "allergen.tomato": ["ketchup"],
};

/** Groups resolved against the phrase book; ids not listed land in "Other". */
export function resolvedGroups() {
  const all = phrasesIn("allergen");
  const listed = new Set(GROUPS.flatMap((g) => g.ids));
  const leftovers = all.filter((p) => !listed.has(p.id));
  return GROUPS.map((g) => {
    const items = g.ids.map((id) => all.find((p) => p.id === id)).filter(Boolean);
    return { group: g, phrases: g.id === "other" ? items.concat(leftovers) : items };
  }).filter((e) => e.phrases.length);
}

const fold = (s) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function searchAllergens(query) {
  const q = fold(query.trim());
  if (!q) return [];
  return resolvedGroups().flatMap(({ group, phrases }) =>
    phrases.filter((p) => [p.english, group.title, ...(SEARCH_TERMS[p.id] ?? [])].some((t) => fold(t).includes(q))));
}

// MARK: Phone numbers

/** GB + "07700 900000" -> "+44 7700 900000". Italy, San Marino and Vatican keep the 0. */
export function internationalNumber(region, local) {
  const n = (local ?? "").trim();
  const dial = DIAL[region];
  if (!n || n.startsWith("+") || !dial) return n;
  const national = ["IT", "SM", "VA"].includes(region) ? n : n.replace(/^0+/, "");
  return `${dial} ${national}`;
}

export const dialRegions = () => {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  return Object.keys(DIAL).map((r) => ({ region: r, dial: DIAL[r], name: names.of(r) ?? r }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

export const telHref = (number) => "tel:" + (number ?? "").replace(/[^\d+]/g, "");
