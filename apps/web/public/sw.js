/*
 * Stepwise service worker: lets a lab the student already opened load again with no connection
 * (spec/Tech.md, Offline-tolerant runner). Answers typed offline live in the page's outbox, not
 * here. Registered only for signed-in owners, never on a room-code guest computer, and its cache
 * is deleted on sign-out.
 */
const PAGES = "stepwise-pages-v1";
const ASSETS = "stepwise-assets-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== PAGES && k !== ASSETS).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

/** Network first, falling back to the last copy this browser saw. */
async function networkFirst(request) {
  const cache = await caches.open(PAGES);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;
    throw error;
  }
}

/** Build assets are content-hashed, so a cached copy is always correct. */
async function cacheFirst(request) {
  const cache = await caches.open(ASSETS);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  // A lab page, its Finish page, and the lab's data: only what the runner needs offline.
  const lab = /^\/labs\/[^/]+(\/finish)?$/.test(url.pathname);
  const labData = /^\/api\/labs\/[^/]+$/.test(url.pathname);
  if ((request.mode === "navigate" && lab) || labData) {
    event.respondWith(networkFirst(request));
  }
});

self.addEventListener("message", (event) => {
  if (event.data === "clear") {
    event.waitUntil(caches.delete(PAGES));
  }
});
