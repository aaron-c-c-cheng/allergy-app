// Service worker: keeps a copy of the app so it opens with no signal, which
// is when travellers need it most.
//
// ELI5: the first visit puts every file in a lunchbox (the cache). Later
// visits eat from the lunchbox straight away, and quietly fetch a fresh one
// in the background for next time.
//
// tools/build_web.py replaces BUILD_ID with a hash of the site's files, so
// every deploy gets a new lunchbox and old ones are thrown away.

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
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("allergo-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache first, then refresh in the background ("stale while revalidate").
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const network = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
