const CACHE_PREFIX = "tabi-";
const STATIC_CACHE = "tabi-cache-v1.3.0";
const SHELL_CACHE = "tabi-shell-v1.3.0";
const ALLOWED_CACHES = new Set([STATIC_CACHE, SHELL_CACHE]);

const PRECACHE_URLS = [
  "/offline",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/icon/192",
  "/icon/512",
];

function isStaticAssetPath(pathname) {
  if (pathname.startsWith("/_next/static/")) {
    return true;
  }
  if (
    pathname === "/favicon.ico" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/apple-icon" ||
    pathname.startsWith("/icon")
  ) {
    return true;
  }
  return /\.(?:css|js|woff2|svg|png|ico)$/i.test(pathname);
}

function shouldBypassPath(pathname) {
  return (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/invite") ||
    pathname === "/sw.js"
  );
}

async function precacheOfflineAssets() {
  const [shellCache, staticCache] = await Promise.all([
    caches.open(SHELL_CACHE),
    caches.open(STATIC_CACHE),
  ]);

  for (const url of PRECACHE_URLS) {
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) {
        continue;
      }

      if (url === "/offline") {
        await shellCache.put(url, response.clone());
        const html = await response.text();
        const staticMatches = html.match(
          /\/_next\/static\/[^"'\s<>]+\.(?:js|css)/g,
        );
        if (staticMatches && staticMatches.length > 0) {
          const uniqueAssets = Array.from(new Set(staticMatches));
          await Promise.allSettled(
            uniqueAssets.map(async (assetUrl) => {
              const assetRes = await fetch(assetUrl, { cache: "no-store" });
              if (assetRes.ok) {
                await staticCache.put(assetUrl, assetRes);
              }
            }),
          );
        }
      } else {
        await staticCache.put(url, response);
      }
    } catch {
      // Ignore individual precache failures so SW installation remains resilient
    }
  }
}

async function clearAllTabiCaches() {
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter((key) => key.startsWith(CACHE_PREFIX))
      .map((key) => caches.delete(key)),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    precacheOfflineAssets().then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith(CACHE_PREFIX) && !ALLOWED_CACHES.has(key),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "CLEAR_TABI_CACHES") {
    return;
  }

  const clearPromise = clearAllTabiCaches().then(() => {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true });
    }
  });

  if (typeof event.waitUntil === "function") {
    event.waitUntil(clearPromise);
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (shouldBypassPath(url.pathname)) {
    return;
  }

  if (isStaticAssetPath(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response.ok && response.type === "basic") {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkPromise;
      }),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (url.pathname === "/offline" && response.ok) {
            const shellCache = await caches.open(SHELL_CACHE);
            await shellCache.put("/offline", response.clone());
          }
          return response;
        })
        .catch(async () => {
          const shellCache = await caches.open(SHELL_CACHE);
          const cachedOffline = await shellCache.match("/offline");
          if (cachedOffline) {
            return cachedOffline;
          }

          return new Response(
            "<!doctype html><html lang='zh-Hant'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>離線模式｜Tabi</title></head><body style='font-family:sans-serif;background:#F7F5F0;color:#181715;padding:24px'><h1>目前處於離線狀態</h1><p>請重新連線後再存取此頁面。</p><p><a href='/offline'>前往離線檢視頁</a></p></body></html>",
            {
              status: 503,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            },
          );
        }),
    );
  }
});
