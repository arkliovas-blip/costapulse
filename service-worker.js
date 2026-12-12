const PREFIX = `costapulse-pwa-${encodeURIComponent(new URL(self.registration.scope).pathname)}-`;
const CACHE = `${PREFIX}2eef57170ca65bb1`;
const CORE = ["./", "index.html", "styles.css", "i18n.js", "marine-planning.js", "browser-config.js",
  "browser-api.js", "app.js", "pwa.js", "manifest.webmanifest", "images/costapulse-background.png",
  "images/costapulse-logo.png", "images/icon-192.png", "images/icon-512.png"];
const CDN = ["https://cdn.jsdelivr.net/npm/bootstrap@5.3.8/dist/css/bootstrap.min.css",
  "https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js"];

self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(CORE.map(path => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })));
  for (const url of CDN) {
    try {
      const response = await fetch(url, { mode: "cors" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await cache.put(url, response);
    } catch (error) { console.warn("CostaPulse optional CDN cache unavailable:", url, error); }
  }
})()));

self.addEventListener("activate", event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const local = url.origin === self.location.origin && url.href.startsWith(self.registration.scope);
  if (!local && !CDN.includes(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(event.request);
    if (saved) return saved;
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    } catch (error) {
      console.warn("CostaPulse offline resource:", url.href, error);
      if (event.request.mode === "navigate") {
        const page = await cache.match(new URL("index.html", self.registration.scope).href);
        if (page) return page;
      }
      throw error;
    }
  })());
});
