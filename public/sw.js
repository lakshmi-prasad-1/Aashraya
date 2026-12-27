/* Aashraya service worker.
 *
 * It does two small jobs and nothing else:
 *   1. Keeps the app's own static files (scripts, styles, icons) so the app opens fast.
 *   2. Shows a friendly page when the phone has no internet.
 *
 * It NEVER stores pages, API replies, receipts or any resident / money data. Everything private always comes
 * from the server, so nothing about a person or a payment can be left behind on a shared phone.
 */
const VERSION = "v2";
const STATIC_CACHE = `aashraya-static-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("aashraya-") && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Page opens: go to the network. Only when that fails (no internet) show the offline page.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Hashed build files never change, so keep the first copy. Icons and the crest rarely change.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/brand/")) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      }),
    );
  }
  // Everything else (data, API, receipts, files) is left alone: it goes straight to the server.
});
