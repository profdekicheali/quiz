/* Offline support: the app works without internet once opened one time (everything except the AI). */
const CACHE = "obd-app-v1";

self.addEventListener("install", (e) => {
  // precache the page and every build file it references, so the very first visit is enough
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      const base = ["./", "./index.html", "./manifest.webmanifest", "./icon.svg"];
      await c.addAll(base).catch(() => {});
      try {
        const html = await (await fetch("./index.html", { cache: "no-store" })).text();
        const urls = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
        await c.addAll(urls);
        // fonts referenced from the CSS bundle
        for (const css of urls.filter((u) => u.endsWith(".css"))) {
          const text = await (await fetch(css)).text();
          const fonts = [...text.matchAll(/url\(["']?([^)"']+\.woff2)["']?\)/g)].map((m) => new URL(m[1], new URL(css, self.location.href)).href);
          await c.addAll(fonts).catch(() => {});
        }
      } catch {
        /* offline during install: runtime caching still applies */
      }
    }),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return; // AI API and other hosts: network only

  if (req.mode === "navigate") {
    // network first so updates arrive, cached page when offline
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html").then((r) => r || caches.match("./"))),
    );
    return;
  }

  // hashed build files, fonts, icons: cache first
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
