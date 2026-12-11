// Service worker: keeps a copy of the app so it opens with no signal, which
// is when travellers need it most.
//
// ELI5: the first visit packs every file into a lunchbox (the cache). Later
// visits eat from the lunchbox, so the app opens instantly even offline.
// Every time the app opens, or comes back to the front, the browser checks
// whether this file changed. tools/build_web.py stamps BUILD_ID with a hash
// of the whole site, so every deploy changes this file. When it has changed,
// the new worker packs a fresh lunchbox, takes over, and the page reloads
// itself onto the new version (see app.js: "Updates").
//
// Python analogy: a versioned cache, like functools.lru_cache keyed on the
// build id. Files are never mixed across versions: one build, one cache.

const BUILD_ID = "dev";
const CACHE = `allergo-${BUILD_ID}`;
const FILES = [
  "./",
  "index.html",
  "app.css",
  "js/app.js",
  "js/logic.js",
  "js/icons.js",
  "phrasebook.json",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
  "fonts/atkinson-hyperlegible-next-latin.woff2",
  "fonts/atkinson-hyperlegible-next-latin-ext.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // cache: "reload" skips the browser's own HTTP cache, so the new
      // lunchbox gets this deploy's files, not yesterday's.
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("allergo-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Serve from this build's cache; fall back to the network for anything not in it.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      return cached || fetch(request);
    })
  );
});
