# AllerGo web app

The same app as the iPhone version, in a browser. It works on phones and computers, and can be installed to the home screen so it opens with no signal.

ELI5: the iPhone app and the web app are two kitchens cooking from one recipe book. The recipe book is `phrasebook.json` (built from `data/`). Neither kitchen keeps its own copy of the phrases, so a translation fix reaches both.

## Run it on your computer

```
python3 tools/build_web.py --serve
```

Then open http://localhost:8000. To try the phone layout, open your browser's developer tools and turn on the device toolbar.

## What is where

| File | Python/SQL analogy | What it does |
| --- | --- | --- |
| `js/logic.js` | a module of dataclasses and pure functions | Port of the Swift `Models/`: fallback chain, card builder, allergen groups, dial codes |
| `js/app.js` | Jinja templates plus click handlers | Port of the Swift `Views/`: every screen |
| `js/icons.js` | | Line icons standing in for SF Symbols |
| `app.css` | | Look and layout: bottom tabs on phones, sidebar from 900px wide |
| `sw.js` | a local cache | Keeps a copy of the app for offline use |
| `tests/` | `unittest` | `node --test web/tests/*.test.mjs` |

## Hosting (Cloudflare Pages, free, repo stays private)

Cloudflare watches `main` and rebuilds the site on every merge. Settings it needs:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Framework preset | None |
| Build command | `python3 tools/build_web.py` |
| Build output directory | `_site` |
| Root directory | leave empty |

Pull requests get their own preview URL automatically.

## Keeping it in step with the iPhone app

- Phrases, countries and languages: nothing to do. Both apps read the same `phrasebook.json`.
- The small lists in code (allergen groups, search words, which lines go on the card, emergency order, dial codes): if you change one in Swift, change it in `js/logic.js` too. `tools/test_web_parity.py` fails in CI until both match.

## Differences from the iPhone app

- The profile is saved in the browser (localStorage), not SwiftData. Clearing site data deletes it. Nothing is sent anywhere.
- Browsers cannot raise screen brightness. Waiter Mode and Emergency keep the screen awake instead (Screen Wake Lock), where the browser supports it.
- Call buttons are `tel:` links. On a computer they open whatever calling app is installed, if any.
- Chinese text is tagged with its language, so phones pick a Traditional or Simplified font correctly.
