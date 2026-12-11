# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Mobile-first web app, installable to the home screen (PWA), so it ships without a paid Apple developer account. The SwiftUI app in `AllergyApp/` reads the same `phrasebook.json`; `tools/test_web_parity.py` keeps the code lists in step.

## Stack
Plain HTML, CSS and JavaScript, no framework. `tools/build_web.py` assembles `_site/`; Cloudflare Pages hosts it. PWA with a service worker for offline use.

## Users
Travellers with food allergies eating abroad, often anxious, in a noisy restaurant, holding up a phone for staff who don't share their language. The secondary reader is the waiter or chef, who reads the card in a few seconds. First testers are the owner's friends who have allergies.

## Product Purpose
The user picks a country, then a language (Switzerland > French), chooses allergens and severity, and shows staff a card in the local language. It also offers phrases for conversation and emergencies, with that country's emergency numbers. Success means staff understand the allergy quickly and correctly, and the user trusts the card enough to rely on it.

## Positioning
A free, virtual allergy card that lives on your phone, instead of a paid printed card. It's funded by tips and optional one-time unlocks (Trip Pass, Lifetime). No subscription, no ads.

## Operating Context
It's used at the table, at a counter, or in a pharmacy, often in bright or dim light. The phone gets handed or turned toward staff. In an emergency, the user needs the right local number and phrases fast. It works offline from a bundled phrasebook.

## Capabilities and Constraints
- No sign-in; the profile stays on the device. The interface is English-only in v1.
- Screens: My Card, Waiter Mode (short card first, "More for the kitchen" behind a tap), Ask staff, Emergency, Profile (destination, allergens grouped as in AllergenGroups, severity, emergency contact, appearance), Report a problem.
- Safety text is never machine-translated. Only `status=human_reviewed` rows count as reviewed. Everything else shows a beta warning.
- Missing translations fall back up the locale chain, then to English.
- Emergency numbers are not yet verified (release blocker).
- Terms: "All nuts, such as..." rather than "tree nuts".

## Brand Commitments
The name AllerGo is in use; nothing else is fixed. Copy rules: compact, verb-first, one term per concept, no em dashes.

## Evidence on Hand
Phrase data is in `data/`, and translation review status is in `docs/TRANSLATION_REVIEW.md`. There are no testimonials, ratings or user numbers yet, so don't invent any.

## Product Principles
1. The staff reader comes first. If the waiter can't read it in seconds, it has failed.
2. Be honest about uncertainty. Reviewed and beta are always distinguishable.
3. Calm under stress. Users are anxious, so nothing should add noise.
4. Free core, fair extras. Never lock the safety card behind a paywall.

## Accessibility & Inclusion
Support the iOS defaults well: Dynamic Type, Dark Mode, VoiceOver, Reduce Motion.
