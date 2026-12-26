/* NEXORA service worker: serves the pictures the member uploaded (IndexedDB) and keeps the app usable offline. */
const CACHE = "nexora-v1", BASE = new URL("./", self.location).pathname;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const picture = (key) => new Promise((ok) => {
  const none = () => ok(new Response(null, { status: 404 })), r = indexedDB.open("nexora-files", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onerror = none;
  r.onsuccess = () => { const db = r.result, g = db.transaction("files").objectStore("files").get(key); g.onerror = none; g.onsuccess = () => { db.close(); g.result ? ok(new Response(g.result, { headers: { "Content-Type": g.result.type || "image/webp" } })) : none(); }; };
});
/* Caching happens on the side: a full or refused cache must never break the download itself. */
const store = (e, key, res) => { if (res.status === 200) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {})); } return res; };
const cacheFirst = async (e) => (await caches.match(e.request).catch(() => undefined)) ?? store(e, e.request, await fetch(e.request));
const networkFirst = async (e, key) => { try { return store(e, key, await fetch(e.request)); } catch (err) { const c = await caches.match(key); if (c) return c; throw err; } };

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (u.pathname.startsWith("/api/files/")) return e.respondWith(picture(decodeURIComponent(u.pathname.slice(11))));
  if (!u.pathname.startsWith(BASE)) return;
  if (e.request.mode === "navigate") return e.respondWith(networkFirst(e, BASE));
  // Hashed build files never change; pictures change rarely and are heavy.
  if (/\/(assets|wallpapers|landing|icons)\//.test(u.pathname)) return e.respondWith(cacheFirst(e));
  e.respondWith(networkFirst(e, e.request));
});
