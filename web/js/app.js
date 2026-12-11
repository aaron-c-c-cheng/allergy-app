// The app shell: saved profile, hash router, and every screen.
// Python analogy: each view is a function that returns an HTML string, and
// clicks are handled in one place by reading data-action attributes.

import * as B from "./book.js";
import { icon } from "./icons.js";

// MARK: Profile (stored on this device only, never sent anywhere)

const KEY = "allergy-card.profile.v1";
const DEFAULTS = {
  allergenIDs: [], userName: "", severity: "anaphylaxis", countryCode: "", localeCode: "",
  contactName: "", contactPhone: "", contactRegion: "", appearance: "system", setupComplete: false,
};
let profile = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
// ?demo fills a sample profile for screenshots (like the Swift app's -demo flag). It replaces the saved one.
if (new URLSearchParams(location.search).has("demo")) {
  profile = { ...DEFAULTS, allergenIDs: ["allergen.peanut", "allergen.tree_nuts", "allergen.milk", "allergen.crustaceans"],
    userName: "Alex", countryCode: "HK", localeCode: "yue-Hant", contactName: "Sam", contactPhone: "07700 900000",
    contactRegion: "GB", setupComplete: true, appearance: new URLSearchParams(location.search).get("theme") || "light" };
}
const save = () => localStorage.setItem(KEY, JSON.stringify(profile));
const hasDestination = () => profile.countryCode && profile.localeCode;

// MARK: Helpers

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const app = document.getElementById("app");
const go = (hash) => { location.hash = hash; };
let ui = { search: "", openGroups: new Set(), kitchen: false, answer: null, pickCountry: null, countrySearch: "" };

/** Local text large, English small under it. lang= lets screen readers and fonts pick the right script. */
const phraseLine = (l, cls = "") => `<div class="phrase ${cls}">
  <p class="local" lang="${esc(profile.localeCode)}">${esc(l.local)}</p>
  ${l.local !== l.english ? `<p class="english" lang="en">${esc(l.english)}</p>` : ""}
</div>`;

/** The die-cut warning stickers: the app's one visual signature. Shape carries meaning, not just colour. */
function sticker(kind, local, english, extra = "") {
  const mark = { severe: "!", chef: "?", beta: "β", info: "i" }[kind];
  return `<div class="sticker sticker-${kind}" ${extra}>
    <span class="sticker-mark" aria-hidden="true"><span>${mark}</span></span>
    <div>${local ? `<p class="sticker-local" lang="${esc(profile.localeCode)}">${esc(local)}</p>` : ""}
    <p class="sticker-english">${esc(english)}</p></div>
  </div>`;
}

/** Shown to the user (never to staff) when any line is a draft or missing. */
function betaNotice(lines) {
  const beta = lines.some(B.isBetaLine);
  if (!beta) return "";
  const missing = lines.some((l) => l.state === "missing");
  return sticker("beta", "", missing
    ? "Beta translation. Not yet checked by a native speaker, and some lines show in English."
    : "Beta translation. Not yet checked by a native speaker.", 'role="note"');
}

function destinationRow(action = "change-destination") {
  if (!hasDestination()) return `<button class="dest" data-action="${action}">${icon("pin")}<span><b>Choose destination</b></span>${icon("chevron")}</button>`;
  const c = B.country(profile.countryCode);
  return `<button class="dest" data-action="${action}" aria-label="Destination: ${esc(c?.name)}, ${esc(B.languageName(profile.localeCode))}. Change">
    ${icon("pin")}<span><b>${esc(c?.name)}</b><small>${esc(B.languageName(profile.localeCode))}${B.isBeta(profile.localeCode) ? " · Beta" : ""}</small></span>
    <span class="dest-change">Change</span></button>`;
}

const tabs = (active) => `<nav class="tabs" aria-label="Main">
  ${[["card", "My Card", "card"], ["ask", "Ask", "chat"], ["emergency", "Emergency", "cross"], ["profile", "Profile", "person"]]
    .map(([id, label, ic]) => `<a href="#/${id}" class="tab ${active === id ? "is-active" : ""}" ${active === id ? 'aria-current="page"' : ""}>${icon(ic)}<span>${label}</span></a>`).join("")}
</nav>`;

const screen = (tab, title, body, { back } = {}) => `
  <header class="bar">${back ? `<a class="back" href="${back}" aria-label="Back">${icon("back")}</a>` : ""}<h1>${esc(title)}</h1></header>
  <main class="content" id="main">${body}</main>${tab ? tabs(tab) : ""}`;

// MARK: My Card

function viewCard() {
  const card = B.buildCard(profile);
  const name = profile.userName.trim();
  const items = B.orderedAllergens(profile.allergenIDs).map((id) => `<li>${esc(B.shortName(B.phrase(id)?.english ?? id))}</li>`).join("");
  return screen("card", name ? `Hi, ${name}` : "My Card", `
    ${destinationRow()}
    <section class="label label-preview" aria-label="Your card">
      <div class="label-head"><span>Allergy card</span><span>What staff see</span></div>
      <ul class="preview-list">${items}</ul>
      <div class="sticker-row">${sticker(card.severity.id === "intolerance" ? "chef" : "severe", "", card.severity.label)}</div>
      <div class="perf" aria-hidden="true"></div>
    </section>
    <button class="primary big" data-action="show-staff">${icon("hand")}<span>Show to staff</span></button>
    ${betaNotice(card.all)}
    <a class="link-row" href="#/profile/allergens">${icon("edit")}<span>Edit allergens</span>${icon("chevron")}</a>`);
}

// MARK: Waiter Mode (handed to staff: no beta warnings, those are for the user)

function viewWaiter() {
  const card = B.buildCard(profile);
  const sevLines = card.short.severity;
  const sevKind = card.severity.id === "intolerance" ? "chef" : "severe";
  return `<div class="waiter" role="dialog" aria-label="Allergy card for staff">
    <header class="waiter-bar"><button class="ghost" data-action="close-waiter">${icon("close")}<span>Close</span></button>
      <span class="waiter-lang">${esc(B.languageName(profile.localeCode))}</span></header>
    <article class="label label-waiter">
      <div class="label-head"><span>Allergy card</span><span>${esc(B.country(profile.countryCode)?.name)}</span></div>
      ${phraseLine(card.short.intro, "intro")}
      <ul class="allergens">${card.short.allergens.map((l) => `<li>${phraseLine(l)}</li>`).join("")}</ul>
      <div class="stickers">
        ${sticker(sevKind, sevLines.map((l) => l.local).join(" "), sevLines.map((l) => l.english).join(" "))}
        ${sticker("chef", card.short.ask.map((l) => l.local).join(" "), card.short.ask.map((l) => l.english).join(" "))}
      </div>
      <div class="kitchen" ${ui.kitchen ? "" : "hidden"}>
        ${card.kitchen.map((s) => `<section><h2>${esc(s.title)}</h2>${s.lines.map((l) => phraseLine(l, "small")).join("")}</section>`).join("")}
      </div>
      <div class="perf" aria-hidden="true"></div>
    </article>
    <div class="waiter-actions">
      <button class="secondary" data-action="toggle-kitchen" aria-expanded="${ui.kitchen}">${icon(ui.kitchen ? "up" : "pan")}<span>${ui.kitchen ? "Hide kitchen details" : "More for the kitchen"}</span></button>
      <a class="secondary" href="#/ask">${icon("chat")}<span>Ask staff</span></a>
    </div>
  </div>`;
}

// MARK: Ask staff

const TONE = {
  "staff_answer.safe": "safe", "staff_answer.no": "neutral", "staff_answer.not_safe": "danger",
  "staff_answer.contains_allergen": "danger", "staff_answer.may_contain": "warn", "staff_answer.not_sure": "warn",
};

function viewAsk() {
  const qs = B.phrasesIn("question").map((p) => B.line(p.id, profile.localeCode));
  return screen("ask", "Ask staff", `
    <p class="lede">Pick a question. Staff tap an answer in their language.</p>
    ${betaNotice(qs)}
    <ul class="list label">${qs.map((q) => `<li><a href="#/ask/${encodeURIComponent(q.id)}">${phraseLine(q, "small")}${icon("chevron")}</a></li>`).join("")}</ul>`);
}

function viewQuestion(id) {
  const q = B.line(id, profile.localeCode);
  const answers = B.phrasesIn("staff_answer").filter((p) => p.id !== "staff_answer.tap_instruction").map((p) => B.line(p.id, profile.localeCode));
  const a = ui.answer && answers.find((x) => x.id === ui.answer);
  const body = a ? `
      <section class="answer tone-${TONE[a.id] ?? "neutral"}" aria-live="polite">
        <p class="answer-kicker">They answered</p>
        <p class="answer-english">${esc(a.english)}</p>
        ${a.local !== a.english ? `<p class="answer-local" lang="${esc(profile.localeCode)}">${esc(a.local)}</p>` : ""}
        <button class="secondary" data-action="ask-again">${icon("redo")}<span>Ask again</span></button>
      </section>` : `
      ${phraseLine(B.line("staff_answer.tap_instruction", profile.localeCode), "small")}
      <div class="answers">${answers.map((x) => `<button class="answer-tile tone-${TONE[x.id] ?? "neutral"}" data-action="answer" data-id="${esc(x.id)}">${phraseLine(x, "small")}</button>`).join("")}</div>`;
  return screen("ask", "Ask staff", `<article class="label label-question">${phraseLine(q, "question")}<div class="rule"></div>${body}</article>`, { back: "#/ask" });
}

// MARK: Emergency (free forever, works offline)

const EMERGENCY_IDS = [
  "emergency.reaction", "emergency.autoinjector", "emergency.help_inject", "emergency.thigh",
  "emergency.call_ambulance", "emergency.lie_down", "emergency.sit_if_breathing", "emergency.second_dose", "emergency.contact",
];

function viewEmergency() {
  const c = B.country(profile.countryCode);
  const contactNumber = B.internationalNumber(profile.contactRegion, profile.contactPhone);
  const lines = EMERGENCY_IDS.filter((id) => id !== "emergency.contact" || profile.contactPhone).map((id) => B.line(id, profile.localeCode));
  const call = (label, number, sub, kind = "danger") => `<a class="call call-${kind}" href="${B.telHref(number)}">${icon("phone")}<span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span></a>`;
  return screen("emergency", "Emergency", `
    ${destinationRow()}
    ${c ? `<div class="calls">
      ${call(`Call ${c.emergencyNumber}`, c.emergencyNumber, "Emergency services")}
      ${c.ambulanceNumber !== c.emergencyNumber ? call(`Ambulance ${c.ambulanceNumber}`, c.ambulanceNumber, "") : ""}
      ${profile.contactPhone ? call(`Call ${profile.contactName || "emergency contact"}`, contactNumber, contactNumber, "contact") : ""}
    </div>
    ${c.emergencyNote ? `<p class="note">${esc(c.name)}: ${esc(c.emergencyNote)}</p>` : ""}
    ${!c.numbersVerified ? sticker("info", "", "These numbers are not verified yet. Confirm them locally.") : ""}` : ""}
    ${betaNotice(lines)}
    <h2 class="section-title">Show this to people nearby</h2>
    <ol class="label steps">${lines.map((l) => `<li>${phraseLine(l)}${l.id === "emergency.contact" ? `<p class="contact-number">${esc(profile.contactName ? profile.contactName + ": " : "")}${esc(contactNumber)}</p>` : ""}</li>`).join("")}</ol>`);
}

// MARK: Profile

function viewProfile() {
  const n = profile.allergenIDs.length;
  const contact = profile.contactPhone ? `${profile.contactName || "Contact"} · ${B.internationalNumber(profile.contactRegion, profile.contactPhone)}` : "Not set";
  return screen("profile", "Profile", `
    ${destinationRow()}
    <section class="form label">
      <label class="field"><span>Your name</span><input type="text" data-bind="userName" value="${esc(profile.userName)}" autocomplete="given-name" placeholder="Optional"></label>
      <p class="hint">Used to greet you on My Card.</p>
    </section>
    <ul class="list label">
      <li><a href="#/profile/allergens"><span class="row-text"><b>Allergens</b><small>${n ? `${n} selected · ${esc(B.severity(profile.severity).label)}` : "None yet"}</small></span>${icon("chevron")}</a></li>
      <li><a href="#/profile/contact"><span class="row-text"><b>Emergency contact</b><small>${esc(contact)}</small></span>${icon("chevron")}</a></li>
    </ul>
    <section class="form label">
      <fieldset class="segmented"><legend>Appearance</legend>
        ${[["system", "Match device"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => `<label><input type="radio" name="appearance" value="${v}" data-bind="appearance" ${profile.appearance === v ? "checked" : ""}><span>${l}</span></label>`).join("")}
      </fieldset>
    </section>
    <p class="fineprint">Your card is saved on this device only. Nothing is sent anywhere.</p>`);
}

/** Search, grouped allergens, severity, and a Done button at the bottom. */
function viewAllergens({ setup = false } = {}) {
  const chosen = new Set(profile.allergenIDs);
  const row = (p) => `<label class="check"><input type="checkbox" data-action="toggle-allergen" value="${esc(p.id)}" ${chosen.has(p.id) ? "checked" : ""}><span class="box" aria-hidden="true">${icon("check")}</span><span>${esc(p.english)}</span></label>`;
  const q = ui.search.trim();
  let list;
  if (q) {
    const results = B.searchAllergens(q);
    list = results.length ? results.map(row).join("") : `<p class="empty">No match. Try another word or open Other.</p>`;
  } else {
    list = B.resolvedGroups().map(({ group, phrases }) => {
      const count = phrases.filter((p) => chosen.has(p.id)).length;
      const open = ui.openGroups.has(group.id) || count > 0;
      return `<details class="group" data-group="${group.id}" ${open ? "open" : ""}><summary><span>${esc(group.title)}</span>${count ? `<span class="count">${count}</span>` : ""}${icon("chevron")}</summary>${phrases.map(row).join("")}</details>`;
    }).join("");
  }
  const body = `
    ${setup ? `<p class="step">Step 2 of 3</p>` : ""}
    <h2 class="section-title">What are you allergic to?</h2>
    <div class="search">${icon("search")}<input type="search" id="allergen-search" placeholder="Search, e.g. prawn or dairy" value="${esc(ui.search)}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search allergens"></div>
    <div class="label checklist" id="allergen-list">${list}</div>
    <h2 class="section-title">How serious is it?</h2>
    <fieldset class="label radios"><legend class="sr-only">Severity</legend>
      ${B.SEVERITIES.map((s) => `<label class="radio"><input type="radio" name="severity" value="${s.id}" data-bind="severity" ${profile.severity === s.id ? "checked" : ""}><span class="dot" aria-hidden="true"></span><span>${esc(s.label)}</span></label>`).join("")}
    </fieldset>
    <button class="primary" data-action="${setup ? "setup-finish" : "allergens-done"}" ${setup && !profile.allergenIDs.length ? "disabled" : ""}>${setup ? "Make my card" : "Done"}</button>`;
  return setup ? screen(null, "Your allergens", body, { back: "#/setup" }) : screen("profile", "Allergens", body, { back: "#/profile" });
}

function viewContact() {
  const regions = B.dialRegions();
  return screen("profile", "Emergency contact", `
    <section class="form label">
      <label class="field"><span>Name</span><input type="text" data-bind="contactName" value="${esc(profile.contactName)}" autocomplete="off" placeholder="e.g. Sam"></label>
      <label class="field"><span>Country code</span><select data-bind="contactRegion"><option value="">Choose</option>${regions.map((r) => `<option value="${r.region}" ${profile.contactRegion === r.region ? "selected" : ""}>${esc(r.name)} (${r.dial})</option>`).join("")}</select></label>
      <label class="field"><span>Phone</span><input type="tel" data-bind="contactPhone" value="${esc(profile.contactPhone)}" autocomplete="off" placeholder="07700 900000"></label>
    </section>
    <p class="hint">Shown on Emergency so someone nearby can call them.</p>
    <a class="primary" href="#/profile">Done</a>`, { back: "#/profile" });
}

/** Country, then language when the country has more than one. */
function viewDestination({ setup = false } = {}) {
  const back = setup ? null : "#/profile";
  if (ui.pickCountry) {
    const c = B.country(ui.pickCountry);
    return screen(null, c.name, `
      ${setup ? `<p class="step">Step 1 of 3</p>` : ""}
      <h2 class="section-title">Which language?</h2>
      <ul class="list label">${c.locales.map((l) => `<li><button data-action="pick-locale" data-id="${esc(l)}"><span class="row-text"><b>${esc(B.languageName(l))}</b>${B.isBeta(l) ? "<small>Beta translation</small>" : ""}</span>${icon("chevron")}</button></li>`).join("")}</ul>
      <button class="ghost" data-action="pick-country-back">${icon("back")}<span>Other country</span></button>`, {});
  }
  const q = ui.countrySearch.trim().toLowerCase();
  const list = B.getBook().countries.filter((c) => !q || c.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  return screen(null, setup ? "Where are you going?" : "Destination", `
    ${setup ? `<p class="step">Step 1 of 3</p><p class="lede">Your card will be in the local language.</p>` : ""}
    <div class="search">${icon("search")}<input type="search" id="country-search" placeholder="Search countries" value="${esc(ui.countrySearch)}" autocomplete="off" aria-label="Search countries"></div>
    <ul class="list label" id="country-list">${list.map((c) => `<li><button data-action="pick-country" data-id="${c.code}"><span class="row-text"><b>${esc(c.name)}</b><small>${c.locales.map(B.languageName).map(esc).join(", ")}</small></span>${icon("chevron")}</button></li>`).join("") || `<li class="empty">No country found.</li>`}</ul>`, { back });
}

function viewWelcome() {
  return `<main class="welcome" id="main">
    <div class="label label-welcome">
      <div class="label-head"><span>Allergy card</span><span>Free</span></div>
      <h1>Eat safely abroad.</h1>
      <p>Show restaurant staff your allergies in their language. Checked by people, never machine-translated on the spot.</p>
      ${sticker("info", "", "Works offline, so it still opens when there is no signal.")}
      <div class="perf" aria-hidden="true"></div>
    </div>
    <a class="primary big" href="#/setup/destination">${icon("pin")}<span>Make my card</span></a>
    <p class="fineprint on-ground">Saved on this device only. No account.</p>
  </main>`;
}

// MARK: Router

let wakeLock = null;
async function setWake(on) {
  try {
    if (on && "wakeLock" in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request("screen");
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not supported or refused: the card still works */ }
}

function route() {
  const path = location.hash.replace(/^#\//, "") || (profile.setupComplete ? "card" : "welcome");
  const [base, sub] = path.split("/");
  if (!profile.setupComplete && !["welcome", "setup"].includes(base)) return go("#/welcome");
  const views = {
    welcome: viewWelcome,
    setup: () => (sub === "allergens" ? viewAllergens({ setup: true }) : viewDestination({ setup: true })),
    card: viewCard, waiter: viewWaiter, emergency: viewEmergency,
    ask: () => (sub ? viewQuestion(decodeURIComponent(sub)) : viewAsk()),
    profile: () => (sub === "allergens" ? viewAllergens() : sub === "contact" ? viewContact() : sub === "destination" ? viewDestination() : viewProfile()),
  };
  const view = views[base] ?? viewCard;
  document.body.dataset.screen = base;
  app.innerHTML = view();
  setWake(base === "waiter" || base === "emergency" || (base === "ask" && !!sub));
  const title = app.querySelector("h1")?.textContent;
  document.title = title ? `${title} · Allergy Card` : "Allergy Card";
}

function rerender(keepFocusId) {
  const y = window.scrollY;
  const sel = keepFocusId && document.getElementById(keepFocusId)?.selectionStart;
  route();
  window.scrollTo(0, y);
  if (keepFocusId) { const el = document.getElementById(keepFocusId); el?.focus(); if (sel != null) el.setSelectionRange(sel, sel); }
}

function applyAppearance() {
  document.documentElement.dataset.theme = profile.appearance;
}

// MARK: Events

app.addEventListener("click", (e) => {
  const t = e.target.closest("[data-action]");
  if (!t || t.matches("input")) return;
  const a = t.dataset.action;
  if (a === "show-staff") go("#/waiter");
  else if (a === "close-waiter") { ui.kitchen = false; go("#/card"); }
  else if (a === "toggle-kitchen") { ui.kitchen = !ui.kitchen; rerender(); }
  else if (a === "answer") { ui.answer = t.dataset.id; rerender(); }
  else if (a === "ask-again") { ui.answer = null; rerender(); }
  else if (a === "change-destination") { ui.pickCountry = null; ui.countrySearch = ""; go("#/profile/destination"); }
  else if (a === "pick-country") {
    const c = B.country(t.dataset.id);
    if (c.locales.length === 1) pickLocale(c.code, c.locales[0]);
    else { ui.pickCountry = c.code; rerender(); window.scrollTo(0, 0); }
  } else if (a === "pick-locale") pickLocale(ui.pickCountry, t.dataset.id);
  else if (a === "pick-country-back") { ui.pickCountry = null; rerender(); }
  else if (a === "allergens-done") { ui.search = ""; go("#/profile"); }
  else if (a === "setup-finish") { profile.setupComplete = true; save(); ui.search = ""; go("#/card"); }
});

function pickLocale(countryCode, localeCode) {
  profile.countryCode = countryCode; profile.localeCode = localeCode; save();
  ui.pickCountry = null; ui.countrySearch = "";
  go(profile.setupComplete ? "#/profile" : "#/setup/allergens");
}

app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.action === "toggle-allergen") {
    const set = new Set(profile.allergenIDs);
    t.checked ? set.add(t.value) : set.delete(t.value);
    profile.allergenIDs = [...set]; save();
    const finish = app.querySelector('[data-action="setup-finish"]');
    if (finish) finish.disabled = !profile.allergenIDs.length;
    const group = t.closest("details");
    if (group) {
      const n = group.querySelectorAll("input:checked").length;
      let badge = group.querySelector(".count");
      if (n && !badge) { badge = document.createElement("span"); badge.className = "count"; group.querySelector("summary span").after(badge); }
      if (badge) n ? (badge.textContent = n) : badge.remove();
    }
  } else if (t.dataset.bind) {
    profile[t.dataset.bind] = t.value; save();
    if (t.dataset.bind === "appearance") applyAppearance();
  }
});

app.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "allergen-search") { ui.search = t.value; rerender("allergen-search"); }
  else if (t.id === "country-search") { ui.countrySearch = t.value; rerender("country-search"); }
  else if (t.dataset.bind && t.type !== "radio") { profile[t.dataset.bind] = t.value; save(); }
});

app.addEventListener("toggle", (e) => {
  const d = e.target;
  if (d.matches?.("details.group")) d.open ? ui.openGroups.add(d.dataset.group) : ui.openGroups.delete(d.dataset.group);
}, true);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") route();
});

window.addEventListener("hashchange", () => {
  if (!location.hash.startsWith("#/ask/")) ui.answer = null;
  route(); window.scrollTo(0, 0);
});

// MARK: Start

applyAppearance();
B.loadBook().then(route).catch(() => {
  app.innerHTML = `<main class="content"><p class="empty">The phrasebook could not load. Check your connection once, then it works offline.</p></main>`;
});

if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js");
