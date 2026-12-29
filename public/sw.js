/* KisanSetu Service Worker — Network first, then cache. Never caches /api/ requests. */
const CACHE_NAME = "kisansetu-offline-v2";

const PRECACHE_SAME_ORIGIN = [
  "/",
  "/kisansetu-login.html",
  "/kisansetu-home.html",
  "/offline.js",
  "/privacy.html",
  "/terms.html"
];

const PRECACHE_EXTERNAL = [
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js",
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js",
  "https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg"
];

function isCacheableExternal(url) {
  return (
    url.hostname === "www.gstatic.com" &&
    (url.pathname.startsWith("/firebasejs/10.14.1/") ||
      url.pathname === "/firebasejs/ui/2.0.0/images/auth/google.svg")
  );
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_SAME_ORIGIN.map((path) =>
          cache.add(new Request(path, { cache: "reload" }))
        )
      );
      await Promise.allSettled(
        PRECACHE_EXTERNAL.map(async (url) => {
          const isModule = url.endsWith(".js");
          const req = new Request(url, { mode: isModule ? "cors" : "no-cors" });
          const res = await fetch(req);
          if (res && (res.ok || res.type === "opaque")) {
            await cache.put(url, res);
          }
        })
      );
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("kisansetu-offline-") && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  const sameOrigin = url.origin === self.location.origin;

  // Never cache or intercept API requests or the service worker script itself
  if (sameOrigin && (url.pathname.startsWith("/api/") || url.pathname === "/sw.js")) {
    return;
  }

  const shouldHandle =
    (sameOrigin &&
      (url.pathname === "/" ||
        url.pathname === "/kisansetu-home.html" ||
        url.pathname === "/kisansetu-login.html" ||
        url.pathname === "/offline.js" ||
        url.pathname === "/privacy" ||
        url.pathname === "/privacy.html" ||
        url.pathname === "/terms" ||
        url.pathname === "/terms.html" ||
        /\.(?:png|jpg|jpeg|webp|svg|gif|ico)$/i.test(url.pathname))) ||
    isCacheableExternal(url);

  if (!shouldHandle) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && (res.ok || res.type === "opaque")) {
          const copy = res.clone();
          const cacheKey = req.mode === "navigate" ? url.pathname : req;
          caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const exact = await cache.match(req);
        if (exact) return exact;
        if (req.mode === "navigate" || sameOrigin) {
          const byPath = await cache.match(url.pathname);
          if (byPath) return byPath;
          if (url.pathname === "/") {
            const login = await cache.match("/kisansetu-login.html");
            if (login) return login;
          }
          if (req.mode === "navigate") {
            const home = await cache.match("/kisansetu-home.html");
            if (home) return home;
            const login = await cache.match("/kisansetu-login.html");
            if (login) return login;
          }
        }
        return new Response("Offline: this resource is not cached yet.", {
          status: 503,
          statusText: "Service Unavailable",
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      })
  );
});
