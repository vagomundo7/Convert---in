const CACHE_NAME = "convert-in-v1";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png"
];
const MP3_LIB_URL = "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js";

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_ASSETS);
    // Cache MP3 encoder best-effort so MP3 works offline after first online load
    try {
      const resp = await fetch(new Request(MP3_LIB_URL, { mode: "cors" }));
      if (resp && resp.ok) {
        await cache.put(MP3_LIB_URL, resp);
      }
    } catch (_) {
      // Ignore if offline during install; WAV fallback still works offline
    }
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }
  if (!url.protocol.startsWith("http")) return;

  // Version-pinned MP3 encoder: cache-first
  if (url.href === MP3_LIB_URL) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(MP3_LIB_URL);
      if (cached) return cached;
      try {
        const resp = await fetch(req);
        if (resp && resp.ok) cache.put(MP3_LIB_URL, resp.clone());
        return resp;
      } catch (_) {
        return new Response("", { status: 504 });
      }
    })());
    return;
  }

  // Same-origin app shell: stale-while-revalidate with offline fallback
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);

      const networkPromise = fetch(req)
        .then((resp) => {
          if (resp && resp.ok) {
            cache.put(req, resp.clone());
          }
          return resp;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const fresh = await networkPromise;
      if (fresh) return fresh;

      if (req.mode === "navigate") {
        const fallback = await cache.match("./index.html");
        if (fallback) return fallback;
      }
      return new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
    })());
  }
});
