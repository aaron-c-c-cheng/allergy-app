// The web app's screens: a port of AllergyApp/AllergyApp/Views.
//
// How it works, ELI5: the address bar's "#/..." part says which screen to
// show (like a tab name). `render()` looks at it and rebuilds the page from
// the saved profile and the phrase book. Tapping things changes the profile,
// saves it in the browser, and calls `render()` again.
//
// Python analogy: each `screenX()` function is a Jinja template rendered in
// the browser instead of on a server. `h()` is the autoescape.

import {
  PhraseBook, CardBuilder, flagEmoji, anyBeta, anyMissing, severityCases, severityFor,
  shortName, resolvedGroups, searchAllergens, emergencyPhraseIDs, answerTone,
  allDialCodes, dialTable, regionName, deviceRegion, newProfile, isUsable, contactDialNumber,
} from "./logic.js";
import { icons, groupIcons } from "./icons.js";

// ------------------------------------------------------------------ Settings

/** Where problem reports go. Same as ReportConfig in ProblemReport.swift: off until the worker is deployed. */
const REPORT_CONFIG = { endpoint: null, appKey: "" };

const PROFILE_KEY = "allergo.profile.v1";
const APPEARANCE_KEY = "allergo.appearance";

// --------------------------------------------------------------------- State

let book = null;
let profile = loadProfile();
const ui = {
  showKitchen: false,
  answer: null,          // Ask staff: the answer staff tapped
  expandedGroups: new Set(),
  allergenSearch: "",
  destinationSearch: "",
  dialSearch: "",
  report: { screen: "My Card", message: "", includeAllergens: false, sending: false, error: "", sent: false },
};
let lastRouteKey = "";
let installPrompt = null;

/** The profile lives in the browser's localStorage: on this device only, like SwiftData on the phone. */
function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
    if (saved && typeof saved === "object") return { ...newProfile(), ...saved };
  } catch { /* corrupt storage: start fresh */ }
  return newProfile();
}

function saveProfile() {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch { /* private mode or storage full: keep working in memory */ }
}

function update(changes, { rerender = true } = {}) {
  Object.assign(profile, changes);
  saveProfile();
  if (rerender) render();
}

// ------------------------------------------------------------------- Helpers

/** Escape text for HTML. Every value from data or the user goes through this. */
function h(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function route() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(query) };
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function card() {
  return new CardBuilder(book, profile.allergenIDs, profile.severityRaw, profile.localeCode);
}

/** One phrase as staff see it: the local language big, English small underneath. */
function phraseLine(line, { size = "l", bold = false } = {}) {
  const english = line.local !== line.english
    ? `<div class="phrase-english" lang="en">${h(line.english)}</div>` : "";
  return `<div class="phrase size-${size}">
    <div class="phrase-local${bold ? " bold" : ""}" lang="${h(line.lang)}">${h(line.local)}</div>${english}
  </div>`;
}

/**
 * A die-cut warning sticker, the app's one visual signature (see DESIGN.md).
 * The shape carries the meaning, so it never depends on colour alone:
 * diamond = severe, circle = ask the chef, square = beta, rounded square = note.
 * `local` is optional: user-facing stickers are English only.
 */
function sticker(kind, english, { local = "", lang = "", title = "", role = "" } = {}) {
  const mark = { severe: "!", chef: "?", beta: "β", info: "i" }[kind];
  return `<div class="sticker sticker-${kind}"${role ? ` role="${role}"` : ""}>
    <span class="sticker-mark" aria-hidden="true"><span>${mark}</span></span>
    <div class="sticker-text">
      ${title ? `<div class="sticker-title">${h(title)}</div>` : ""}
      ${local ? `<div class="sticker-local" lang="${h(lang)}">${h(local)}</div>` : ""}
      <div class="sticker-english" lang="en">${h(english)}</div>
    </div>
  </div>`;
}

/** Shown to the user (never inside Waiter Mode) when a card is not fully reviewed. */
function betaNotice(lines) {
  if (!anyBeta(lines)) return "";
  const text = anyMissing(lines)
    ? "Some lines are not translated and show in English. The rest are AI drafts no native speaker has checked."
    : "Some lines are AI drafts no native speaker has checked.";
  return sticker("beta", text, { title: "Beta translation", role: "note" });
}

const betaBadge = () => `<span class="badge" aria-label="Beta translation">BETA</span>`;

function pageHeader(title, { back = null, backLabel = "Back", trailing = "" } = {}) {
  const backLink = back
    ? `<a class="back-link" href="${h(back)}">${icons.chevronLeft}<span>${h(backLabel)}</span></a>` : "";
  const bar = backLink || trailing ? `<div class="header-bar">${backLink}<span class="spacer"></span>${trailing}</div>` : "";
  return `<header class="page-header">${bar}${title ? `<h1>${h(title)}</h1>` : ""}</header>`;
}

function destinationButton(back, { inForm = false } = {}) {
  const country = book.country(profile.countryCode);
  const lang = profile.localeCode
    ? `<div class="dest-lang">${h(book.languageName(profile.localeCode))}${book.isBeta(profile.localeCode) ? betaBadge() : ""}</div>`
    : "";
  return `<a class="destination${inForm ? " in-form" : " surface"}" href="#/destination?back=${encodeURIComponent(back)}" aria-label="Change destination">
    <span class="dest-flag">${country ? flagEmoji(country.code) : "🌍"}</span>
    <span class="dest-text"><span class="dest-name">${h(country?.name ?? "Choose destination")}</span>${lang}</span>
    <span class="dest-change">Change</span>
  </a>`;
}

// ---------------------------------------------------------------- Wake lock

// The web cannot set screen brightness like the iPhone app does, but it can
// stop the screen going to sleep while staff read it (Screen Wake Lock API).
let wakeLock = null;
let wantWakeLock = false;

async function setWakeLock(on) {
  wantWakeLock = on;
  try {
    if (on && !wakeLock && "wakeLock" in navigator && document.visibilityState === "visible") {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { /* not supported or denied: the card still works */ }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && wantWakeLock) setWakeLock(true);
});

// ------------------------------------------------------------------- Screens

const tabs = [
  { id: "card", title: "My Card", icon: icons.card },
  { id: "ask", title: "Ask", icon: icons.ask },
  { id: "emergency", title: "Emergency", icon: icons.emergency },
  { id: "profile", title: "Profile", icon: icons.gear },
];

function screenCard() {
  const c = card();
  const name = profile.userName.trim();
  const items = c.orderedAllergenIDs.map((id) =>
    `<li>${h(shortName(book.phrase(id)?.english ?? id))}</li>`).join("");
  const sev = severityFor(profile.severityRaw);
  return `${pageHeader(name ? `Hi, ${name}` : "My Card")}
  <div class="stack">
    ${destinationButton("#/card")}
    <section class="label" aria-label="Allergy card">
      <div class="label-head"><span>Allergy card</span><span>What staff see</span></div>
      ${items ? `<ul class="preview-list">${items}</ul>` : '<p class="muted">No allergens chosen yet</p>'}
      ${sticker(sev.id === "intolerance" ? "chef" : "severe", sev.label)}
      <div class="perf" aria-hidden="true"></div>
    </section>
    <a class="show-staff" href="#/waiter" aria-describedby="show-hint">${icons.hand}<span>Show to staff</span></a>
    <span id="show-hint" class="sr-only">Opens your card in the local language</span>
    ${betaNotice(c.allLines)}
  </div>`;
}

function screenWaiter() {
  const c = card();
  const byId = Object.fromEntries(c.shortSections.map((s) => [s.id, s]));
  // The "ask" section holds the severity lines first, then the ask. Severity
  // gets the severe sticker (or the chef one for an intolerance).
  const askLines = byId.ask?.lines ?? [];
  const sevLines = askLines.filter((l) => l.id.startsWith("intro."));
  const chefLines = askLines.filter((l) => !l.id.startsWith("intro."));
  const join = (lines, key) => lines.map((l) => l[key]).join(" ");
  const lang = askLines[0]?.lang ?? "";
  const sevKind = profile.severityRaw === "intolerance" ? "chef" : "severe";
  const country = book.country(profile.countryCode);
  const kitchenSection = (s) => `<section class="kitchen-section"><h2>${h(s.title)}</h2>
      ${s.lines.map((l) => phraseLine(l, { size: "m" })).join("")}</section>`;
  return `<div class="waiter">
    <div class="waiter-bar"><a class="text-button" href="#/card">${icons.close}<span>Close</span></a>
      <span class="waiter-lang">${h(book.languageName(profile.localeCode))}</span></div>
    <article class="label label-waiter">
      <div class="label-head"><span>Allergy card</span><span>${h(country?.name ?? "")}</span></div>
      ${(byId.allergic_to?.lines ?? []).map((l) => phraseLine(l, { size: "l" })).join("")}
      <ul class="allergens">${(byId.allergens?.lines ?? []).map((l) => `<li>${phraseLine(l, { size: "xl", bold: true })}</li>`).join("")}</ul>
      <div class="stickers">
        ${sevLines.length ? sticker(sevKind, join(sevLines, "english"), { local: join(sevLines, "local"), lang }) : ""}
        ${chefLines.length ? sticker("chef", join(chefLines, "english"), { local: join(chefLines, "local"), lang }) : ""}
      </div>
      ${ui.showKitchen ? `<div class="kitchen">${c.kitchenSections.map(kitchenSection).join("")}</div>` : ""}
      <div class="perf" aria-hidden="true"></div>
    </article>
    <div class="waiter-actions">
      <button class="big-button" data-action="toggle-kitchen" aria-expanded="${ui.showKitchen}">
        ${ui.showKitchen ? icons.chevronUp : icons.pan}<span>${ui.showKitchen ? "Hide kitchen details" : "More for the kitchen"}</span>
      </button>
      <a class="big-button" href="#/ask?from=waiter">${icons.ask}<span>Ask staff</span></a>
    </div>
  </div>`;
}

function screenAsk(query) {
  const fromWaiter = query.get("from") === "waiter";
  const questions = book.phrasesIn("question").map((p) => book.line(p.id, profile.localeCode));
  const suffix = fromWaiter ? "?from=waiter" : "";
  return `${pageHeader("Ask staff", fromWaiter ? { back: "#/waiter", backLabel: "Card" } : {})}
  <div class="stack">
    ${betaNotice(questions)}
    <h2 class="section-title">Choose a question</h2>
    <div class="list surface">
      ${questions.map((q) => `<a class="row" href="#/ask/${encodeURIComponent(q.id)}${suffix}">
        ${phraseLine(q, { size: "m" })}<span class="row-chevron">${icons.chevronRight}</span></a>`).join("")}
    </div>
  </div>`;
}

function screenQuestion(id, query) {
  const fromWaiter = query.get("from") === "waiter";
  const question = book.line(id, profile.localeCode);
  const answers = book.phrasesIn("staff_answer")
    .filter((p) => p.id !== "staff_answer.tap_instruction")
    .map((p) => book.line(p.id, profile.localeCode));
  let body;
  if (ui.answer) {
    const a = ui.answer;
    const tone = answerTone[a.id] ?? "accent";
    body = `<div class="answer surface tone-${tone}" aria-live="polite">
      <div class="answer-label">They answered</div>
      <div class="answer-english" lang="en">${h(a.english)}</div>
      ${a.local !== a.english ? `<div class="answer-local" lang="${h(a.lang)}">${h(a.local)}</div>` : ""}
      <button class="pill tone-bg-${tone}" data-action="ask-again">${icons.refresh}<span>Ask again</span></button>
    </div>`;
  } else {
    body = `${phraseLine(book.line("staff_answer.tap_instruction", profile.localeCode), { size: "m" })}
    <div class="answers">
      ${answers.map((a) => `<button class="answer-option tone-bg-${answerTone[a.id] ?? "accent"}" data-action="answer" data-id="${h(a.id)}">
        ${phraseLine(a, { size: "m" })}</button>`).join("")}
    </div>`;
  }
  return `${pageHeader("", { back: `#/ask${fromWaiter ? "?from=waiter" : ""}`, backLabel: "Questions" })}
  <div class="stack">
    ${phraseLine(question, { size: "xxl" })}
    <hr>
    ${body}
  </div>`;
}

function callButton(title, number, { subtitle = "", tone = "danger", icon = icons.phone } = {}) {
  const digits = (number || "").replace(/[^0-9+]/g, "");
  if (!digits) return "";
  return `<a class="call-button tone-${tone}" href="tel:${h(digits)}">
    <span class="call-icon">${icon}</span>
    <span class="call-text"><span class="call-title">${h(title)}</span>${subtitle ? `<span class="call-sub">${h(subtitle)}</span>` : ""}</span>
    <span class="call-chevron">${icons.chevronRight}</span>
  </a>`;
}

function screenEmergency() {
  const country = book.country(profile.countryCode);
  const hasContact = profile.emergencyContactPhone.trim() !== "";
  const lines = emergencyPhraseIDs
    .filter((id) => id !== "emergency.contact" || hasContact)
    .map((id) => book.line(id, profile.localeCode));
  const dial = contactDialNumber(profile);
  const contactLabel = profile.emergencyContactName ? `${profile.emergencyContactName}: ${dial}` : dial;

  let countryBlock = "";
  if (country) {
    countryBlock += callButton(`Call ${country.emergencyNumber}`, country.emergencyNumber, { subtitle: "Emergency services" });
    if (country.ambulanceNumber !== country.emergencyNumber) {
      countryBlock += callButton(`Ambulance ${country.ambulanceNumber}`, country.ambulanceNumber, { icon: icons.cross });
    }
    if (country.emergencyNote) countryBlock += `<p class="footnote">${h(country.name)}: ${h(country.emergencyNote)}</p>`;
    if (!country.numbersVerified) {
      // Release blocker: see data/countries.csv. Remove once every row is verified.
      countryBlock += sticker("info", "These numbers are not verified yet. Confirm them locally.");
    }
  }
  const contactButton = hasContact
    ? callButton(`Call ${profile.emergencyContactName || "emergency contact"}`, dial, { subtitle: dial, tone: "contact", icon: icons.person })
    : "";

  return `${pageHeader("Emergency")}
  <div class="stack">
    ${destinationButton("#/emergency")}
    ${countryBlock}
    ${contactButton}
    ${betaNotice(lines)}
    <h2 class="section-title plain">Show this to people nearby</h2>
    <div class="surface emergency-lines">
      ${lines.map((l) => `<div class="emergency-line">${phraseLine(l, { size: "xl" })}
        ${l.id === "emergency.contact" ? `<div class="contact-number" lang="en">${h(contactLabel)}</div>` : ""}</div>`).join("<hr>")}
    </div>
    <p class="footnote muted">On a computer, call buttons open your calling app if you have one.</p>
  </div>`;
}

function profileRow(href, title, detail, icon, tint) {
  return `<a class="row" href="${href}">
    <span class="row-icon tint-${tint}">${icon}</span>
    <span class="row-text"><span class="row-title">${h(title)}</span><span class="row-detail">${h(detail)}</span></span>
    <span class="row-chevron">${icons.chevronRight}</span>
  </a>`;
}

function screenProfile(isOnboarding) {
  const n = profile.allergenIDs.length;
  const allergenSummary = n === 0 ? "None chosen yet" : `${n} selected`;
  const contactSummary = profile.emergencyContactPhone.trim()
    ? `${profile.emergencyContactName || "Contact"} · ${contactDialNumber(profile)}` : "Not set";
  const appearance = { system: "Match device", light: "Light", dark: "Dark" }[getAppearance()];
  const base = isOnboarding ? "#/setup" : "#/profile";

  const doneButton = isOnboarding
    ? `<button class="text-button strong" data-action="finish-setup" ${isUsable(profile) ? "" : "disabled"}>Done</button>` : "";

  const intro = isOnboarding ? `
    <div class="intro surface">
      <p><strong>AllerGo</strong> shows staff a card about your food allergies in their language. Set it up once; it is saved in this browser only.</p>
    </div>` : "";
  const settings = isOnboarding ? "" : `
    <h2 class="section-title">Settings</h2>
    <div class="list surface">
      ${profileRow("#/profile/appearance", "Appearance", appearance, icons.appearance, "indigo")}
      ${profileRow("#/profile/report", "Report a problem", "Wrong translation, bug or idea", icons.report, "orange")}
    </div>
    ${installCard()}
    <h2 class="section-title">About</h2>
    <div class="surface">
      <p class="footnote muted">This app shows fixed phrases written in advance. It cannot tell you whether food is safe. It is not medical advice. Always carry your medication.</p>
      <p class="footnote muted">Your profile is saved in this browser only. Nothing is sent anywhere.</p>
    </div>`;

  return `${pageHeader(isOnboarding ? "Set up your card" : "Profile", { trailing: doneButton })}
  <div class="stack">
    ${intro}
    <h2 class="section-title">Destination</h2>
    <div class="list surface">${destinationButton(base, { inForm: true })}</div>

    <h2 class="section-title">You</h2>
    <div class="list surface">
      <label class="field"><span class="sr-only">Your name</span>
        <input type="text" id="user-name" placeholder="Your name (optional)" autocomplete="given-name" value="${h(profile.userName)}">
      </label>
    </div>
    <p class="footer-note">Used to greet you on My Card.</p>

    <h2 class="section-title">Your card</h2>
    <div class="list surface">
      ${profileRow(`${base}/allergens`, "Allergens", allergenSummary, icons.allergens, "red")}
      ${profileRow(`${base}/contact`, "Emergency contact", contactSummary, icons.contact, "blue")}
    </div>
    ${isOnboarding && n === 0 ? `<p class="footer-note">Choose at least one allergen to finish.</p>` : ""}
    ${isOnboarding && n > 0 && !isUsable(profile) ? `<p class="footer-note">Choose a destination to finish.</p>` : ""}
    ${isOnboarding ? `<button class="primary-button" data-action="finish-setup" ${isUsable(profile) ? "" : "disabled"}>Done</button>` : settings}
  </div>`;
}

function installCard() {
  if (window.matchMedia("(display-mode: standalone)").matches) return "";
  const button = installPrompt
    ? `<button class="pill tone-bg-accent" data-action="install">${icons.download}<span>Install AllerGo</span></button>` : "";
  return `<h2 class="section-title">Use it offline</h2>
  <div class="surface install">
    <p class="footnote">Add AllerGo to your home screen so it opens without signal. On iPhone: Safari's Share button, then <strong>Add to Home Screen</strong>. On Android: the browser menu, then <strong>Install app</strong>.</p>
    ${button}
  </div>`;
}

function allergenCheckRow(phrase) {
  const selected = profile.allergenIDs.includes(phrase.id);
  return `<button class="row check-row" data-action="toggle-allergen" data-id="${h(phrase.id)}" role="checkbox" aria-checked="${selected}">
    <span class="row-title normal">${h(phrase.english)}</span>
    <span class="check${selected ? " on" : ""}">${selected ? icons.checkCircle : icons.circle}</span>
  </button>`;
}

function allergenResults() {
  const q = ui.allergenSearch.trim();
  if (!q) {
    return resolvedGroups(book).map(({ group, phrases }) => {
      const count = phrases.filter((p) => profile.allergenIDs.includes(p.id)).length;
      const open = ui.expandedGroups.has(group.id);
      return `<div class="group">
        <button class="row group-row" data-action="toggle-group" data-id="${h(group.id)}" aria-expanded="${open}">
          <span class="group-icon">${groupIcons[group.id] ?? groupIcons.other}</span>
          <span class="row-title normal">${h(group.title)}</span>
          ${count ? `<span class="group-count">${count} selected</span>` : ""}
          <span class="group-chevron">${open ? icons.chevronUp : icons.chevronDown}</span>
        </button>
        ${open ? `<div class="group-items">${phrases.map(allergenCheckRow).join("")}</div>` : ""}
      </div>`;
    }).join("");
  }
  const results = searchAllergens(q, book);
  if (!results.length) return `<p class="row muted">No match. Try another word or open Other.</p>`;
  return results.map(allergenCheckRow).join("");
}

function screenAllergens(back) {
  // Groups with something ticked start open, like the iPhone app.
  for (const { group, phrases } of resolvedGroups(book)) {
    if (phrases.some((p) => profile.allergenIDs.includes(p.id)) && !ui.expandedGroups.has(`seen:${group.id}`)) {
      ui.expandedGroups.add(group.id);
      ui.expandedGroups.add(`seen:${group.id}`);
    }
  }
  return `${pageHeader("Allergens", { back, backLabel: back.startsWith("#/setup") ? "Setup" : "Profile" })}
  <div class="stack">
    <h2 class="section-title">What are you allergic to?</h2>
    <div class="list surface">
      <label class="field search-field">${icons.search}<span class="sr-only">Search allergens</span>
        <input type="search" id="allergen-search" placeholder="Search, e.g. prawn or dairy" autocomplete="off" autocapitalize="off" spellcheck="false" value="${h(ui.allergenSearch)}">
      </label>
      <div id="allergen-results">${allergenResults()}</div>
    </div>
    <p class="footer-note">Search or open a group to choose foods.</p>

    <h2 class="section-title">How serious is it?</h2>
    <div class="list surface" role="radiogroup" aria-label="Severity">
      ${severityCases.map((s) => `<button class="row check-row" role="radio" aria-checked="${profile.severityRaw === s.id}" data-action="set-severity" data-id="${s.id}">
        <span class="row-title normal">${h(s.label)}</span>
        <span class="tick">${profile.severityRaw === s.id ? icons.check : ""}</span></button>`).join("")}
    </div>
    <a class="primary-button" href="${h(back)}">Done</a>
  </div>`;
}

function screenContact(back) {
  const code = dialTable[profile.emergencyContactRegion];
  const codeLabel = code ? `${flagEmoji(profile.emergencyContactRegion)} ${code}` : "Choose";
  return `${pageHeader("Emergency contact", { back, backLabel: back.startsWith("#/setup") ? "Setup" : "Profile" })}
  <div class="stack">
    <h2 class="section-title">Optional</h2>
    <div class="list surface">
      <label class="field"><span class="sr-only">Name</span>
        <input type="text" id="contact-name" placeholder="Name" autocomplete="name" value="${h(profile.emergencyContactName)}">
      </label>
      <a class="row" href="${back}/contact/code">
        <span class="row-title normal">Country code</span><span class="row-value">${h(codeLabel)}</span>
        <span class="row-chevron">${icons.chevronRight}</span></a>
      <label class="field"><span class="sr-only">Phone number</span>
        <input type="tel" id="contact-phone" placeholder="Phone number" autocomplete="tel" inputmode="tel" value="${h(profile.emergencyContactPhone)}">
      </label>
    </div>
    <p class="footer-note" id="contact-calls">${profile.emergencyContactPhone.trim() ? `Calls ${h(contactDialNumber(profile))}` : ""}</p>
  </div>`;
}

function dialResults() {
  const q = ui.dialSearch.trim().toLowerCase();
  const codes = allDialCodes().filter((c) => !q || c.name.toLowerCase().includes(q) || c.dial.includes(q));
  return codes.map((c) => `<button class="row" data-action="pick-dial" data-id="${c.region}">
    <span class="dest-flag small">${c.flag}</span><span class="row-title normal">${h(c.name)}</span>
    <span class="row-value">${h(c.dial)}</span>
    <span class="tick">${c.region === profile.emergencyContactRegion ? icons.check : ""}</span></button>`).join("");
}

function screenDialCodes(back) {
  return `${pageHeader("Country code", { back, backLabel: "Contact" })}
  <div class="stack">
    <div class="list surface">
      <label class="field search-field">${icons.search}<span class="sr-only">Search</span>
        <input type="search" id="dial-search" placeholder="Country or code, e.g. +44" autocomplete="off" value="${h(ui.dialSearch)}">
      </label>
      <div id="dial-results">${dialResults()}</div>
    </div>
  </div>`;
}

function getAppearance() {
  const v = localStorage.getItem(APPEARANCE_KEY);
  return v === "light" || v === "dark" ? v : "system";
}

function applyAppearance() {
  const v = getAppearance();
  if (v === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", v);
}

function screenAppearance() {
  const current = getAppearance();
  const options = [["system", "Match device"], ["light", "Light"], ["dark", "Dark"]];
  return `${pageHeader("Appearance", { back: "#/profile", backLabel: "Profile" })}
  <div class="stack"><div class="list surface" role="radiogroup" aria-label="Appearance">
    ${options.map(([id, label]) => `<button class="row check-row" role="radio" aria-checked="${current === id}" data-action="set-appearance" data-id="${id}">
      <span class="row-title normal">${label}</span><span class="tick">${current === id ? icons.check : ""}</span></button>`).join("")}
  </div></div>`;
}

const reportScreens = ["My Card", "Show to staff", "Ask staff", "Emergency", "Profile", "A translation", "Other"];

function screenReport() {
  const r = ui.report;
  const configured = !!REPORT_CONFIG.endpoint;
  if (r.sent) {
    return `${pageHeader("Report a problem", { back: "#/profile", backLabel: "Profile" })}
    <div class="stack"><div class="surface"><p><strong>Report sent.</strong> Thanks. Nothing else to do.</p></div></div>`;
  }
  const canSend = configured && !r.sending && r.message.trim().length >= 5;
  return `${pageHeader("Report a problem", { back: "#/profile", backLabel: "Profile" })}
  <div class="stack">
    ${configured ? "" : `<div class="surface"><p class="muted">Reporting isn't set up in this version yet.</p></div>`}
    <h2 class="section-title">Where did it happen?</h2>
    <div class="list surface"><label class="field select-field"><span class="sr-only">Screen</span>
      <select id="report-screen">${reportScreens.map((s) => `<option${s === r.screen ? " selected" : ""}>${h(s)}</option>`).join("")}</select>
    </label></div>
    <h2 class="section-title">What went wrong?</h2>
    <div class="list surface"><label class="field"><span class="sr-only">Describe what went wrong</span>
      <textarea id="report-message" rows="5" placeholder="Describe what went wrong">${h(r.message)}</textarea>
    </label></div>
    <p class="footer-note">If a translation is wrong, say which line and what it should say.</p>
    <div class="list surface"><label class="row toggle-row"><span class="row-title normal">Include my allergens</span>
      <input type="checkbox" id="report-allergens" ${r.includeAllergens ? "checked" : ""}></label></div>
    <p class="footer-note">Every report includes the app version, your browser, country and language. Allergens are included only if this is on. The developer and an AI assistant read reports. Leave out your name and phone number.</p>
    <button class="primary-button" data-action="send-report" ${canSend ? "" : "disabled"}>${r.sending ? "Sending…" : "Send report"}</button>
    ${r.error ? `<p class="error">${h(r.error)}</p>` : ""}
  </div>`;
}

async function sendReport() {
  const r = ui.report;
  r.sending = true; r.error = ""; render();
  const body = {
    screen: r.screen,
    message: r.message,
    context: {
      appVersion: "web",
      build: document.querySelector('meta[name="build"]')?.content ?? "?",
      iosVersion: "",
      device: navigator.userAgent.slice(0, 120),
      country: profile.countryCode,
      language: profile.localeCode,
      allergens: r.includeAllergens ? profile.allergenIDs : null,
    },
  };
  try {
    const res = await fetch(REPORT_CONFIG.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-App-Key": REPORT_CONFIG.appKey },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    r.sent = true;
  } catch (e) {
    r.error = `Report not sent. Check your connection and try again. (${e.message})`;
  } finally {
    r.sending = false;
    render();
  }
}

function destinationResults(back) {
  const q = ui.destinationSearch.trim().toLowerCase();
  const sorted = [...book.countries].sort((a, b) => a.name.localeCompare(b.name, "en"));
  const results = q
    ? sorted.filter((c) => c.name.toLowerCase().includes(q)
        || c.locales.some((l) => book.languageName(l).toLowerCase().includes(q)))
    : sorted;
  const row = (c) => {
    const current = c.code === profile.countryCode;
    const inner = `<span class="dest-flag">${flagEmoji(c.code)}</span>
      <span class="row-text"><span class="row-title normal">${h(c.name)}</span>
      <span class="row-detail">${h(c.locales.map((l) => book.languageName(l)).join(", "))}</span></span>
      <span class="tick">${current ? icons.check : ""}</span>`;
    return c.locales.length === 1
      ? `<button class="row" data-action="pick-destination" data-country="${c.code}" data-locale="${h(c.locales[0])}">${inner}</button>`
      : `<a class="row" href="#/destination/${c.code}?back=${encodeURIComponent(back)}">${inner}<span class="row-chevron">${icons.chevronRight}</span></a>`;
  };
  const currentCountry = book.country(profile.countryCode);
  return `${!q && currentCountry ? `<h2 class="section-title">Current</h2><div class="list surface">${row(currentCountry)}</div>` : ""}
    <h2 class="section-title">${q ? "Results" : "All countries"}</h2>
    <div class="list surface">${results.map(row).join("") || '<p class="row muted">No match.</p>'}</div>`;
}

function screenDestination(back) {
  return `${pageHeader("Choose destination", { back, backLabel: "Close" })}
  <div class="stack">
    <label class="field search-field surface">${icons.search}<span class="sr-only">Search countries</span>
      <input type="search" id="destination-search" placeholder="Country or language" autocomplete="off" value="${h(ui.destinationSearch)}">
    </label>
    <div id="destination-results" class="stack">${destinationResults(back)}</div>
  </div>`;
}

function screenLanguages(code, back) {
  const country = book.country(code);
  if (!country) return screenDestination(back);
  return `${pageHeader(`${flagEmoji(country.code)} ${country.name}`, { back: `#/destination?back=${encodeURIComponent(back)}`, backLabel: "Countries" })}
  <div class="stack"><div class="list surface">
    ${country.locales.map((l) => {
      const native = book.locale(l)?.nativeName;
      const current = profile.countryCode === country.code && profile.localeCode === l;
      return `<button class="row" data-action="pick-destination" data-country="${country.code}" data-locale="${h(l)}">
        <span class="row-text"><span class="row-title normal">${h(book.languageName(l))}</span>
        ${native && native !== book.languageName(l) ? `<span class="row-detail" lang="${h(l)}">${h(native)}</span>` : ""}</span>
        ${book.isBeta(l) ? betaBadge() : ""}<span class="tick">${current ? icons.check : ""}</span></button>`;
    }).join("")}
  </div></div>`;
}

// -------------------------------------------------------------------- Render

function render() {
  const app = document.getElementById("app");
  if (!book) return;
  let { parts, query } = route();
  const back = query.get("back") || "#/card";

  // First run: setup until the card is usable, like RootView.swift.
  const setupRoutes = ["setup", "destination"];
  if (!profile.setupComplete && !setupRoutes.includes(parts[0])) {
    parts = ["setup"];
    if (location.hash !== "#/setup") history.replaceState(null, "", "#/setup");
  }
  if (profile.setupComplete && parts[0] === "setup") parts = ["profile", ...parts.slice(1)];

  const key = parts.join("/");
  if (key !== lastRouteKey) {
    ui.answer = null;
    if (parts[0] !== "waiter") ui.showKitchen = false;
    if (!key.includes("allergens")) ui.allergenSearch = "";
    if (parts[0] !== "destination") ui.destinationSearch = "";
    if (!key.endsWith("code")) ui.dialSearch = "";
    if (key !== "profile/report") ui.report = { ...ui.report, sent: false, error: "" };
  }
  const changedScreen = key !== lastRouteKey;
  lastRouteKey = key;

  let content;
  let tab = parts[0] || "card";
  let chrome = true;
  const base = profile.setupComplete ? "#/profile" : "#/setup";
  switch (parts[0]) {
    case "waiter": content = screenWaiter(); chrome = false; break;
    case "ask": content = parts[1] ? screenQuestion(parts[1], query) : screenAsk(query); break;
    case "emergency": content = screenEmergency(); break;
    case "destination":
      content = parts[1] ? screenLanguages(parts[1], back) : screenDestination(back);
      chrome = profile.setupComplete;
      tab = back.replace(/^#\//, "").split(/[/?]/)[0];
      break;
    case "setup":
    case "profile": {
      const sub = parts.slice(1).join("/");
      tab = "profile";
      chrome = profile.setupComplete;
      if (sub === "allergens") content = screenAllergens(base);
      else if (sub === "contact") content = screenContact(base);
      else if (sub === "contact/code") content = screenDialCodes(`${base}/contact`);
      else if (sub === "appearance") content = screenAppearance();
      else if (sub === "report") content = screenReport();
      else content = screenProfile(!profile.setupComplete);
      break;
    }
    default: content = screenCard(); tab = "card";
  }

  const nav = chrome ? `<nav class="tabbar" aria-label="Main">
      <div class="brand">${'<img src="icons/icon-192.png" alt="" width="32" height="32">'}<span>AllerGo</span></div>
      ${tabs.map((t) => `<a class="tab${t.id === tab ? " active" : ""}" href="#/${t.id}" aria-label="${t.title}" ${t.id === tab ? 'aria-current="page"' : ""}>
        ${t.icon}<span class="tab-label">${t.title}</span></a>`).join("")}
    </nav>` : "";

  app.className = `shell${chrome ? "" : " no-chrome"}${parts[0] === "waiter" ? " waiter-mode" : ""}`;
  const banner = updateReady
    ? `<div class="update-banner" role="status">A new version is ready.
        <button class="text-button strong" data-action="reload">Update now</button></div>` : "";
  app.innerHTML = `${nav}<main id="main" class="content">${banner}${content}</main>`;

  const holdScreenOn = parts[0] === "waiter" || parts[0] === "emergency" || (parts[0] === "ask" && parts[1]);
  setWakeLock(!!holdScreenOn);
  if (changedScreen) window.scrollTo(0, 0);
  document.title = parts[0] === "waiter" ? "AllerGo card" : "AllerGo";
}

// ------------------------------------------------------------------- Events

document.addEventListener("click", (event) => {
  const el = event.target.closest("[data-action]");
  if (!el || el.disabled) return;
  const id = el.dataset.id;
  switch (el.dataset.action) {
    case "toggle-kitchen":
      ui.showKitchen = !ui.showKitchen;
      render();
      break;
    case "answer": {
      ui.answer = book.line(id, profile.localeCode);
      render();
      navigator.vibrate?.(30);
      break;
    }
    case "ask-again":
      ui.answer = null;
      render();
      break;
    case "toggle-allergen": {
      const ids = profile.allergenIDs.includes(id)
        ? profile.allergenIDs.filter((x) => x !== id)
        : [...profile.allergenIDs, id];
      update({ allergenIDs: ids });
      break;
    }
    case "toggle-group":
      if (ui.expandedGroups.has(id)) ui.expandedGroups.delete(id); else ui.expandedGroups.add(id);
      render();
      break;
    case "set-severity":
      update({ severityRaw: id });
      break;
    case "pick-destination": {
      update({ countryCode: el.dataset.country, localeCode: el.dataset.locale }, { rerender: false });
      const back = route().query.get("back") || (profile.setupComplete ? "#/card" : "#/setup");
      go(back);
      break;
    }
    case "pick-dial":
      update({ emergencyContactRegion: id }, { rerender: false });
      go(`${profile.setupComplete ? "#/profile" : "#/setup"}/contact`);
      break;
    case "set-appearance":
      try { localStorage.setItem(APPEARANCE_KEY, id); } catch { /* ignore */ }
      applyAppearance();
      render();
      break;
    case "finish-setup":
      if (isUsable(profile)) {
        update({ setupComplete: true }, { rerender: false });
        go("#/card");
      }
      break;
    case "send-report":
      sendReport();
      break;
    case "reload":
      location.reload();
      break;
    case "install":
      installPrompt?.prompt();
      installPrompt = null;
      render();
      break;
  }
});

// Typing never re-renders the whole page (that would drop the keyboard);
// only the list under a search box is redrawn.
document.addEventListener("input", (event) => {
  const el = event.target;
  switch (el.id) {
    case "user-name": update({ userName: el.value }, { rerender: false }); break;
    case "contact-name": update({ emergencyContactName: el.value }, { rerender: false }); break;
    case "contact-phone": {
      update({ emergencyContactPhone: el.value }, { rerender: false });
      const note = document.getElementById("contact-calls");
      if (note) note.textContent = el.value.trim() ? `Calls ${contactDialNumber(profile)}` : "";
      break;
    }
    case "allergen-search":
      ui.allergenSearch = el.value;
      document.getElementById("allergen-results").innerHTML = allergenResults();
      break;
    case "destination-search":
      ui.destinationSearch = el.value;
      document.getElementById("destination-results").innerHTML = destinationResults(route().query.get("back") || "#/card");
      break;
    case "dial-search":
      ui.dialSearch = el.value;
      document.getElementById("dial-results").innerHTML = dialResults();
      break;
    case "report-message": {
      ui.report.message = el.value;
      const button = document.querySelector('[data-action="send-report"]');
      if (button) button.disabled = !(REPORT_CONFIG.endpoint && ui.report.message.trim().length >= 5);
      break;
    }
  }
});

document.addEventListener("change", (event) => {
  const el = event.target;
  if (el.id === "report-screen") ui.report.screen = el.value;
  if (el.id === "report-allergens") ui.report.includeAllergens = el.checked;
});

window.addEventListener("hashchange", render);
window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", render);
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  if (route().parts[0] === "profile") render();
});

// ---------------------------------------------------------------------- Boot

async function boot() {
  applyAppearance();
  try {
    const res = await fetch("phrasebook.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    book = new PhraseBook(await res.json());
  } catch (e) {
    document.getElementById("app").innerHTML = `<main class="content"><div class="stack"><div class="notice">
      <span class="notice-icon">${icons.warning}</span><div><div class="notice-title">Could not load the phrase book</div>
      <div class="notice-text">Check your connection and reload. (${h(e.message)})</div></div></div></div></main>`;
    return;
  }
  // Guess the contact's country from the browser's language, like the iPhone app does from the phone.
  if (!profile.emergencyContactRegion) {
    const guess = deviceRegion(navigator.languages || [navigator.language]);
    if (guess) update({ emergencyContactRegion: guess }, { rerender: false });
  }
  render();

  startUpdates();
}

// ------------------------------------------------------------------- Updates

// How a merged PR reaches people, ELI5: Cloudflare publishes the new files.
// Each time the app opens, comes back to the front, or every 30 minutes while
// open, the browser asks "has sw.js changed?". After a deploy it has (new
// build id), so the new version downloads in the background, takes over, and
// the page reloads onto it. If staff are reading the card at that moment, it
// waits and shows a banner instead, then updates when the user leaves.
let updateReady = false;
const busyScreens = ["waiter", "emergency", "ask"];

function isBusy() {
  return busyScreens.includes(route().parts[0]);
}

function applyUpdateIfIdle() {
  if (updateReady && !isBusy()) location.reload();
}

function startUpdates() {
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  // The very first install also "changes controller"; that one is not an update.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || updateReady) return;
    updateReady = true;
    if (isBusy()) render(); else location.reload();
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
    .then((registration) => {
      const check = () => registration.update().catch(() => { /* offline: try again later */ });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") check();
      });
      setInterval(check, 30 * 60 * 1000);
    })
    .catch(() => { /* offline mode unavailable */ });
}

window.addEventListener("hashchange", applyUpdateIfIdle);

boot();

// Exposed for the browser tests only.
window.__allergo = { get profile() { return profile; }, regionName };
