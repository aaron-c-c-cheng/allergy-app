// Offline support: cache the whole app on first visit, so the card works in a
// basement restaurant with no signal. Bump VERSION when the file list changes.
const VERSION = "allergy-card-v1";
const FILES = [
  "./", "index.html", "css/app.css", "js/app.js", "js/book.js", "js/icons.js", "js/dialcodes.js",
  "phrasebook.json", "manifest.webmanifest", "assets/icon.svg", "assets/icon-180.png", "assets/icon-512.png",
  "assets/fonts/atkinson-hyperlegible-next-latin.woff2", "assets/fonts/atkinson-hyperlegible-next-latin-ext.woff2",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first, then the cache: online users always get the latest reviewed
// phrases, and with no signal the last saved copy still opens the card.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
