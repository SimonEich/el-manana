/*
 * El Mañana – Service Worker
 *
 * Ziel: Die App startet auch ohne Internet. Die Daten selbst liegen in IndexedDB
 * (src/lib/db.ts) – hier geht es nur um die App-Dateien.
 *
 *   Seiten (HTML)       Netz zuerst, offline die zuletzt gespeicherte Version
 *   /_next/static/*     Cache zuerst (Dateinamen enthalten einen Hash, ändern sich nie)
 *   Icons, Manifest     aus dem Cache, im Hintergrund aktualisieren
 *   Supabase & Co.      werden nicht angefasst (andere Domain)
 */

const VERSION = "v1";
const PAGES = `el-manana-pages-${VERSION}`;
const STATIC = `el-manana-static-${VERSION}`;
const ASSETS = `el-manana-assets-${VERSION}`;
const MAX_STATIC_ENTRIES = 300;

const SHELL = ["/", "/login", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PAGES);
      // Einzeln, damit eine Weiterleitung (z. B. / -> /login ohne Login) nicht alles abbricht.
      await Promise.all(SHELL.map((url) => cacheIfOk(cache, url)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PAGES, STATIC, ASSETS]);
      for (const key of await caches.keys()) {
        if (key.startsWith("el-manana-") && !keep.has(key)) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

/** Die Seite schickt nach dem Laden die URLs ihrer Skripte/Styles, damit sie offline verfügbar sind. */
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "CACHE_URLS" || !Array.isArray(data.urls)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC);
      for (const url of data.urls) {
        if (typeof url !== "string") continue;
        const u = new URL(url, self.location.origin);
        if (u.origin !== self.location.origin || !u.pathname.startsWith("/_next/static/")) continue;
        if (!(await cache.match(u.href))) await cacheIfOk(cache, u.href);
      }
      await trim(cache, MAX_STATIC_ENTRIES);
    })(),
  );
});

/** Klick auf eine Erinnerung (Bewegungs-Timer): offene App nach vorne holen, sonst öffnen. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const [client] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (client) await client.focus();
      else await self.clients.openWindow("/");
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase usw. direkt ans Netz
  if (url.pathname.startsWith("/auth/")) return; // Login-Rückweg nie aus dem Cache

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
  } else if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC));
  } else if (url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest" || /\.(png|ico|svg|woff2?)$/.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request, ASSETS));
  }
  // Alles andere (z. B. RSC-Anfragen) geht normal ans Netz.
});

async function networkFirstPage(request) {
  const cache = await caches.open(PAGES);
  try {
    const response = await fetch(request);
    // Nur echte Seiten speichern, keine Weiterleitungen (sonst landet z. B. /login unter /).
    if (response.ok && !response.redirected) {
      await cache.put(stripSearch(request.url), response.clone());
    }
    return response;
  } catch {
    const path = new URL(request.url).pathname;
    const cached =
      (await cache.match(stripSearch(request.url))) ??
      (path !== "/login" ? await cache.match("/") : undefined) ??
      (await cache.match("/login"));
    return cached ?? offlinePage();
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => undefined);
  return cached ?? (await network) ?? new Response("", { status: 504 });
}

async function cacheIfOk(cache, url) {
  try {
    const response = await fetch(url, { credentials: "same-origin" });
    if (response.ok && !response.redirected) await cache.put(stripSearch(url), response);
  } catch {
    // offline beim Installieren – dann eben beim nächsten Mal
  }
}

async function trim(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

function stripSearch(url) {
  const u = new URL(url, self.location.origin);
  return u.origin + u.pathname;
}

function offlinePage() {
  return new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>El Mañana – offline</title><body style="font-family:system-ui;padding:2rem;background:#0c0a09;color:#f5f5f4">' +
      "<h1>Offline</h1><p>El Mañana wurde auf diesem Gerät noch nicht online geöffnet. Bitte einmal mit Internet starten.</p>",
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}
