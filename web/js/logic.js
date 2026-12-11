// The web app's "models": a JavaScript port of the Swift files in
// AllergyApp/AllergyApp/Models. No screen code in here, so node can test it
// (web/tests/logic.test.mjs) and tools/test_web_parity.py can check that the
// lists below still match the Swift ones.
//
// Python analogy: this is a plain module of dataclasses and pure functions.
// The phrase data itself is NOT copied here: both apps read the same
// phrasebook.json that tools/build_phrasebook.py writes from data/.

// ---------------------------------------------------------------- PhraseBook

export const ReviewStatus = Object.freeze({
  aiDraft: "ai_draft",
  aiChecked: "ai_checked",
  humanReviewed: "human_reviewed",
});

/** Flag emoji from a two-letter country code, same trick as the Swift code. */
export function flagEmoji(code) {
  return [...(code || "").toUpperCase()]
    .map((c) => String.fromCodePoint(127397 + c.charCodeAt(0)))
    .join("");
}

export class PhraseBook {
  constructor(json) {
    this.sourceLocale = json.sourceLocale;
    this.phrases = json.phrases;
    this.locales = json.locales;
    this.countries = json.countries;
    this.hiddenByAllergen = json.hiddenByAllergen;
    this.translations = json.translations; // locale -> phrase id -> {text, status}
    // Indexes: the SQL primary keys, so lookups are not a scan every time.
    this._phrase = new Map(this.phrases.map((p) => [p.id, p]));
    this._locale = new Map(this.locales.map((l) => [l.code, l]));
    this._country = new Map(this.countries.map((c) => [c.code, c]));
    this._beta = new Map();
  }

  phrase(id) { return this._phrase.get(id); }
  phrasesIn(category) { return this.phrases.filter((p) => p.category === category); }
  country(code) { return this._country.get(code); }
  locale(code) { return this._locale.get(code); }
  languageName(code) { return this.locale(code)?.name ?? code; }

  /**
   * The text to show staff for one phrase in one locale. Walks the fallback
   * chain (es-MX, then es). If nothing is found it returns the English text
   * and says so. It never translates anything on the fly.
   */
  line(phraseID, localeCode) {
    const english = this.phrase(phraseID)?.english ?? phraseID;
    if (localeCode === this.sourceLocale) {
      return cardLine(phraseID, english, english, "reviewed", this.sourceLocale);
    }
    let code = localeCode;
    const seen = new Set();
    while (code && !seen.has(code)) {
      seen.add(code);
      const t = this.translations[code]?.[phraseID];
      if (t) {
        const state = t.status === ReviewStatus.humanReviewed ? "reviewed" : "unreviewed";
        return cardLine(phraseID, english, t.text, state, code);
      }
      code = this.locale(code)?.parent ?? null;
    }
    return cardLine(phraseID, english, english, "missing", this.sourceLocale);
  }

  /** True while any phrase in this language lacks a native speaker's sign-off. */
  isBeta(localeCode) {
    if (!this._beta.has(localeCode)) {
      this._beta.set(localeCode, this.phrases.some((p) => this.line(p.id, localeCode).isBeta));
    }
    return this._beta.get(localeCode);
  }
}

/**
 * One line on a card. `lang` is the language the local text is actually in
 * (English when it fell back), so the browser picks the right font, which
 * matters for Traditional vs Simplified Chinese.
 */
function cardLine(id, english, local, state, lang) {
  return { id, english, local, state, lang, isBeta: state !== "reviewed" };
}

export const anyBeta = (lines) => lines.some((l) => l.isBeta);
export const anyMissing = (lines) => lines.some((l) => l.state === "missing");

// ------------------------------------------------------------------ Severity

export const Severity = Object.freeze({
  anaphylaxis: {
    id: "anaphylaxis",
    label: "Severe, can be life-threatening",
    introPhraseIDs: ["intro.severe", "intro.life_threatening"],
  },
  severe: {
    id: "severe",
    label: "Severe, even traces make me ill",
    introPhraseIDs: ["intro.severe"],
  },
  intolerance: {
    id: "intolerance",
    label: "Intolerance, not life-threatening",
    introPhraseIDs: ["intro.intolerance"],
  },
});
export const severityCases = [Severity.anaphylaxis, Severity.severe, Severity.intolerance];
export const severityFor = (raw) => Severity[raw] ?? Severity.anaphylaxis;

// --------------------------------------------------------------- CardBuilder

/** Cross-contact lines shown for allergies. Intolerances skip them. */
export const crossContactIDs = [
  "cross_contact.intro",
  "cross_contact.fryer",
  "cross_contact.pan",
  "cross_contact.board_knife",
  "cross_contact.separate",
  "cross_contact.remove_not_ok",
];

/** Assembles the card for one profile in one language. Same rules as CardBuilder.swift. */
export class CardBuilder {
  constructor(book, allergenIDs, severityRaw, localeCode) {
    this.book = book;
    this.allergenIDs = allergenIDs;
    this.severity = severityFor(severityRaw);
    this.localeCode = localeCode;
  }

  /** Allergens in the phrase file's order, not the order the user tapped them. */
  get orderedAllergenIDs() {
    const chosen = new Set(this.allergenIDs);
    return this.book.phrasesIn("allergen").map((p) => p.id).filter((id) => chosen.has(id));
  }

  get hiddenIDs() {
    const seen = new Set();
    const result = ["hidden.all_forms"];
    for (const allergen of this.orderedAllergenIDs) {
      for (const hidden of this.book.hiddenByAllergen[allergen] ?? []) {
        if (!seen.has(hidden)) {
          seen.add(hidden);
          result.push(hidden);
        }
      }
    }
    return result;
  }

  lines(ids) { return ids.map((id) => this.book.line(id, this.localeCode)); }

  /** What the waiter sees first: who, what, how bad, and one ask. */
  get shortSections() {
    return [
      { id: "allergic_to", title: "Allergic to", lines: this.lines(["intro.allergic_to"]) },
      { id: "allergens", title: "My allergens", lines: this.lines(this.orderedAllergenIDs) },
      {
        id: "ask",
        title: "Please check",
        lines: this.lines([...this.severity.introPhraseIDs, "hidden.all_forms", "question.ingredients"]),
      },
    ];
  }

  /** The detail for the chef, behind a button in Waiter Mode. */
  get kitchenSections() {
    const result = [
      {
        id: "hidden",
        title: "Hidden ingredients",
        lines: this.lines(this.hiddenIDs.filter((id) => id !== "hidden.all_forms")),
      },
    ];
    if (this.severity !== Severity.intolerance) {
      result.push({ id: "cross_contact", title: "Kitchen", lines: this.lines(crossContactIDs) });
    }
    result.push({
      id: "thanks",
      title: "Thanks",
      lines: this.lines(["intro.not_preference", "intro.thank_you_care"]),
    });
    return result.filter((s) => s.lines.length > 0);
  }

  get sections() { return [...this.shortSections, ...this.kitchenSections]; }
  get allLines() { return this.sections.flatMap((s) => s.lines); }
}

/** "Shellfish such as shrimp, prawns..." becomes "Shellfish" for the chips. */
export function shortName(english) {
  let name = english;
  for (const marker of [", such as", " such as", " (", " and all"]) {
    const i = name.indexOf(marker);
    if (i >= 0) name = name.slice(0, i);
  }
  return name;
}

// ----------------------------------------------------------- AllergenGroups

/** How the allergen picker is grouped. Ids not listed land in "Other". */
export const allergenGroups = [
  { id: "nuts", title: "Nuts", allergenIDs: [
    "allergen.tree_nuts", "allergen.almond", "allergen.hazelnut", "allergen.walnut",
    "allergen.cashew", "allergen.pecan", "allergen.brazil_nut", "allergen.pistachio",
    "allergen.macadamia", "allergen.pine_nut", "allergen.coconut",
  ] },
  { id: "peanuts_legumes", title: "Peanuts and legumes", allergenIDs: [
    "allergen.peanut", "allergen.soy", "allergen.legumes", "allergen.lupin",
  ] },
  { id: "seafood", title: "Fish and seafood", allergenIDs: [
    "allergen.fish", "allergen.crustaceans", "allergen.molluscs",
  ] },
  { id: "dairy_eggs", title: "Milk and eggs", allergenIDs: [
    "allergen.milk", "allergen.egg",
  ] },
  { id: "grains", title: "Grains", allergenIDs: [
    "allergen.gluten", "allergen.wheat", "allergen.buckwheat", "allergen.corn",
  ] },
  { id: "seeds_veg", title: "Seeds and vegetables", allergenIDs: [
    "allergen.sesame", "allergen.mustard", "allergen.celery",
    "allergen.tomato", "allergen.garlic", "allergen.onion",
  ] },
  { id: "fruit", title: "Fruit", allergenIDs: [
    "allergen.peach", "allergen.apple", "allergen.banana", "allergen.mango", "allergen.kiwi",
  ] },
  { id: "meat", title: "Meat", allergenIDs: [
    "allergen.chicken", "allergen.pork", "allergen.red_meat", "allergen.gelatin",
  ] },
  { id: "other", title: "Other", allergenIDs: [
    "allergen.sulphites", "allergen.msg",
  ] },
];

/** Extra words people search for that the English label does not contain. */
export const searchTerms = {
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

/** Lower case, accents removed: "Crème" matches "creme", like localizedStandardContains. */
export function fold(text) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Groups resolved against the phrase book, with leftovers added to "Other". */
export function resolvedGroups(book) {
  const phrases = book.phrasesIn("allergen");
  const byID = new Map(phrases.map((p) => [p.id, p]));
  const listed = new Set(allergenGroups.flatMap((g) => g.allergenIDs));
  const leftovers = phrases.filter((p) => !listed.has(p.id));
  return allergenGroups
    .map((group) => {
      const items = group.allergenIDs.map((id) => byID.get(id)).filter(Boolean);
      if (group.id === "other") items.push(...leftovers);
      return { group, phrases: items };
    })
    .filter((entry) => entry.phrases.length > 0);
}

/** Allergens whose label, group or search terms contain the query. */
export function searchAllergens(query, book) {
  const q = fold(query.trim());
  if (!q) return [];
  return resolvedGroups(book).flatMap(({ group, phrases }) =>
    phrases.filter((p) =>
      [p.english, group.title, ...(searchTerms[p.id] ?? [])].some((s) => fold(s).includes(q))
    )
  );
}

// ------------------------------------------------------------------ Emergency

/** What a bystander needs, in St John Ambulance's anaphylaxis first aid order. */
export const emergencyPhraseIDs = [
  "emergency.reaction",
  "emergency.autoinjector",
  "emergency.help_inject",
  "emergency.thigh",
  "emergency.call_ambulance",
  "emergency.lie_down",
  "emergency.sit_if_breathing",
  "emergency.second_dose",
  "emergency.contact",
];

/** Answers that need the user to stop and think get a colour. */
export const answerTone = {
  "staff_answer.safe": "green",
  "staff_answer.no": "gray",
  "staff_answer.not_safe": "red",
  "staff_answer.contains_allergen": "red",
  "staff_answer.may_contain": "orange",
  "staff_answer.not_sure": "orange",
};

// ------------------------------------------------------------------ DialCodes

/** International calling codes, keyed by region (some codes are shared). */
export const dialTable = {
  "AD": "+376", "AE": "+971", "AF": "+93", "AG": "+1", "AI": "+1", "AL": "+355",
  "AM": "+374", "AO": "+244", "AR": "+54", "AS": "+1", "AT": "+43", "AU": "+61",
  "AW": "+297", "AZ": "+994", "BA": "+387", "BB": "+1", "BD": "+880", "BE": "+32",
  "BF": "+226", "BG": "+359", "BH": "+973", "BI": "+257", "BJ": "+229", "BM": "+1",
  "BN": "+673", "BO": "+591", "BR": "+55", "BS": "+1", "BT": "+975", "BW": "+267",
  "BY": "+375", "BZ": "+501", "CA": "+1", "CD": "+243", "CF": "+236", "CG": "+242",
  "CH": "+41", "CI": "+225", "CK": "+682", "CL": "+56", "CM": "+237", "CN": "+86",
  "CO": "+57", "CR": "+506", "CU": "+53", "CV": "+238", "CW": "+599", "CY": "+357",
  "CZ": "+420", "DE": "+49", "DJ": "+253", "DK": "+45", "DM": "+1", "DO": "+1",
  "DZ": "+213", "EC": "+593", "EE": "+372", "EG": "+20", "ER": "+291", "ES": "+34",
  "ET": "+251", "FI": "+358", "FJ": "+679", "FM": "+691", "FO": "+298", "FR": "+33",
  "GA": "+241", "GB": "+44", "GD": "+1", "GE": "+995", "GF": "+594", "GH": "+233",
  "GI": "+350", "GL": "+299", "GM": "+220", "GN": "+224", "GP": "+590", "GQ": "+240",
  "GR": "+30", "GT": "+502", "GU": "+1", "GW": "+245", "GY": "+592", "HK": "+852",
  "HN": "+504", "HR": "+385", "HT": "+509", "HU": "+36", "ID": "+62", "IE": "+353",
  "IL": "+972", "IN": "+91", "IQ": "+964", "IR": "+98", "IS": "+354", "IT": "+39",
  "JM": "+1", "JO": "+962", "JP": "+81", "KE": "+254", "KG": "+996", "KH": "+855",
  "KI": "+686", "KM": "+269", "KN": "+1", "KP": "+850", "KR": "+82", "KW": "+965",
  "KY": "+1", "KZ": "+7", "LA": "+856", "LB": "+961", "LC": "+1", "LI": "+423",
  "LK": "+94", "LR": "+231", "LS": "+266", "LT": "+370", "LU": "+352", "LV": "+371",
  "LY": "+218", "MA": "+212", "MC": "+377", "MD": "+373", "ME": "+382", "MG": "+261",
  "MH": "+692", "MK": "+389", "ML": "+223", "MM": "+95", "MN": "+976", "MO": "+853",
  "MQ": "+596", "MR": "+222", "MT": "+356", "MU": "+230", "MV": "+960", "MW": "+265",
  "MX": "+52", "MY": "+60", "MZ": "+258", "NA": "+264", "NC": "+687", "NE": "+227",
  "NG": "+234", "NI": "+505", "NL": "+31", "NO": "+47", "NP": "+977", "NR": "+674",
  "NZ": "+64", "OM": "+968", "PA": "+507", "PE": "+51", "PF": "+689", "PG": "+675",
  "PH": "+63", "PK": "+92", "PL": "+48", "PR": "+1", "PS": "+970", "PT": "+351",
  "PW": "+680", "PY": "+595", "QA": "+974", "RE": "+262", "RO": "+40", "RS": "+381",
  "RU": "+7", "RW": "+250", "SA": "+966", "SB": "+677", "SC": "+248", "SD": "+249",
  "SE": "+46", "SG": "+65", "SI": "+386", "SK": "+421", "SL": "+232", "SM": "+378",
  "SN": "+221", "SO": "+252", "SR": "+597", "SS": "+211", "ST": "+239", "SV": "+503",
  "SY": "+963", "SZ": "+268", "TC": "+1", "TD": "+235", "TG": "+228", "TH": "+66",
  "TJ": "+992", "TL": "+670", "TM": "+993", "TN": "+216", "TO": "+676", "TR": "+90",
  "TT": "+1", "TV": "+688", "TW": "+886", "TZ": "+255", "UA": "+380", "UG": "+256",
  "US": "+1", "UY": "+598", "UZ": "+998", "VA": "+39", "VC": "+1", "VE": "+58",
  "VG": "+1", "VI": "+1", "VN": "+84", "VU": "+678", "WS": "+685", "YE": "+967",
  "ZA": "+27", "ZM": "+260", "ZW": "+263",
};

let regionNames = null;
export function regionName(region) {
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(region) ?? region;
  } catch {
    return region;
  }
}

export function allDialCodes() {
  return Object.entries(dialTable)
    .map(([region, dial]) => ({ region, dial, name: regionName(region), flag: flagEmoji(region) }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/**
 * Joins the code and a local number, e.g. GB + "07700 900000" -> "+44 7700 900000".
 * A number already starting with "+" is kept as typed. The leading trunk 0 is
 * dropped, except in Italy, San Marino and Vatican City where it stays.
 */
export function internationalNumber(region, local) {
  const number = (local || "").trim();
  const dial = dialTable[region];
  if (!number || number.startsWith("+") || !dial) return number;
  const keepsZero = ["IT", "SM", "VA"].includes(region);
  const national = keepsZero ? number : number.replace(/^0+/, "");
  return `${dial} ${national}`;
}

/** The browser's region from its language, e.g. "en-GB" -> "GB". */
export function deviceRegion(languages) {
  for (const tag of languages || []) {
    const parts = tag.split("-");
    const region = parts.slice(1).find((p) => /^[A-Za-z]{2}$/.test(p));
    if (region && dialTable[region.toUpperCase()]) return region.toUpperCase();
  }
  return "";
}

// -------------------------------------------------------------------- Profile

/** The saved profile, same fields and defaults as AllergyProfile.swift. */
export function newProfile() {
  return {
    allergenIDs: [],
    userName: "",
    severityRaw: "anaphylaxis",
    countryCode: "",
    localeCode: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    emergencyContactRegion: "",
    setupComplete: false,
    createdAt: new Date().toISOString(),
  };
}

export const hasDestination = (p) => !!p.countryCode && !!p.localeCode;
export const isUsable = (p) => p.allergenIDs.length > 0 && hasDestination(p);
export const contactDialNumber = (p) => internationalNumber(p.emergencyContactRegion, p.emergencyContactPhone);
