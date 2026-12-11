# Design: the pharmacy label

The AllerGo web app (`web/`) is a mobile-first PWA. Its whole visual world comes from one physical object: a pharmacy dispensing label and the bright warning stickers stuck on medicine boxes. Restaurant staff everywhere already know to read and obey those stickers.

Source of truth for tokens: `web/app.css` (`:root`).

## Principles

1. **Waiter Mode is plain on purpose.** Big local-script allergens, English small under each, one warning. Nothing on that screen competes with the allergens.
2. **Every piece of content sits on a label.** The green ground is the shell; white labels hold content. No cards inside cards.
3. **Shape carries meaning, colour backs it up.** Each sticker has its own shape, so severity never depends on colour alone.
4. **The personality goes into My Card, setup and Emergency**, through the ground colour, the label head, the tear-off edge and the stickers. It never goes into Waiter Mode's text.

## Colour

| Token | Light | Dark | Job |
|---|---|---|---|
| `--ground` | `#1f5e4a` | `#0f2e25` | Shell background (pharmacy green) |
| `--ground-deep` | `#174836` | `#0a241c` | Tab bar, destination row |
| `--on-ground` / `--on-ground-2` | `#f1f6f2` / `#bcd3c8` | same / `#9fbcb0` | Text on the ground |
| `--label` | `#fbfbf8` | `#eceee8` | Label stock (stays light in dark mode so Waiter Mode still reads like paper) |
| `--ink` / `--ink-2` | `#14181c` / `#4a5560` | same | Text on labels |
| `--rule` | `#d5d9d4` | `#c9cdc6` | Hairlines between rows |
| `--severe` | `#c8102e` | same | Severe sticker, emergency call buttons only |
| `--chef` | `#f2b705` | same | "Ask the chef" sticker, primary buttons, focus ring, active tab |
| `--safe` / `--warn` / `--danger` | `#1d7a46` / `#9a6a00` / `#b00d27` | same | Staff answers in Ask |

Colour strategy: committed. The green owns the whole ground; red and amber appear only where they mean something.

## Type

- **Face:** Atkinson Hyperlegible Next, self-hosted in `web/fonts/`. It was designed by the Braille Institute for low-vision readers, which matches a card read at arm's length.
- **Chinese** uses the device's own fonts, picked by `lang` (`:lang(zh-Hant)` and so on), so nothing large is downloaded.
- **Scale (px):** 13 label head, 15 secondary, 17 body, 22 large phrase, 28 My Card allergens and Emergency contact, 32 page titles, 34 staff answer. Waiter Mode allergens use `clamp(28px, 8vw, 40px)`.
- **Label head:** `--t-xs`, bold, uppercase, 0.08em tracking, with a 2px ink rule under it. This is the only uppercase text.

## Spacing and shape

- **Spacing:** `--s1` 4, `--s2` 8, `--s3` 12, `--s4` 16, `--s5` 24, `--s6` 32.
- **Radii:** labels 10px, stickers 6px, buttons and search are pills.
- **Touch targets:** 44px minimum. Rows are 48 to 56px, and the primary buttons are 52 to 64px.

## Components

- **Label** (`.label`, and `.surface` for lists and forms): white stock, a soft drop shadow, an optional `.label-head` and an optional `.perf` tear-off edge at the foot.
- **Stickers** (`sticker(kind, english, { local, lang, title })` in `web/js/app.js`):
  - `severe`: red, **diamond** mark. Allergy severity only.
  - `chef`: amber, **circle** mark. "Check with the chef", and intolerance severity.
  - `beta`: label stock with a dashed ink border and a **square** mark. User-facing translation warnings. Never shown in Waiter Mode.
  - `info`: label stock with a **rounded-square** mark. Neutral notes (for example, unverified emergency numbers).
- **Buttons:** `.show-staff` and `.primary-button` are amber with ink text, one per screen. `.big-button` is a ground-coloured outline. `.text-button` is text only.
- **Destination row** (`.destination`): a dark-green bar with the flag, the country, the language and "Change". Inside Profile it sits on a label instead.
- **Rows:** ink line icons in a small outlined square, never coloured tiles. Ink check circles for allergens, an ink tick for severity.
- **Tabs:** 4 sections (My Card, Ask, Emergency, Profile), icon only on phones, a sidebar from 900px. Amber active icon.
- **Icons:** `web/js/icons.js`, 24px grid, 2px round stroke. Don't mix in another set.
- **Staff answers:** tone shows by border style as well as colour (solid green for safe, thick red for no, dashed amber for unsure).

## Motion

One authored moment. When Waiter Mode opens, the label slides up and then the two stickers "stamp" on (scale plus a slight rotation, ease-out). With Reduce Motion on, it's a 200ms fade instead. Buttons scale to 0.97 when pressed. Nothing else animates.

## States to keep

- Beta translation: a `beta` sticker on My Card, Ask and Emergency, and never in Waiter Mode.
- Missing translation: the same sticker, plus "some lines show in English".
- Unverified emergency numbers: an `info` sticker (a release blocker).
- Empty search: "No match. Try another word or open Other."
- Setup: Done stays disabled until the card is usable (a destination and at least one allergen).
- The Allergens screen ends in a Done button, so the list never just stops.
