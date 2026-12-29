/*
 * El Mañana – Service Worker
 *
 * Ziel: Die App startet auch ohne Internet. Die Daten selbst liegen in IndexedDB
 * (src/lib/db.ts) – hier geht es nur um die App-Dateien.
 *
 *   Seiten (HTML)       Netz zuerst (höchstens 2 s), sonst die zuletzt gespeicherte Version
 *   /_next/static/*     Cache zuerst (Dateinamen enthalten einen Hash, ändern sich nie)
 *   Icons, Manifest     aus dem Cache, im Hintergrund aktualisieren
 *   Supabase & Co.      werden nicht angefasst (andere Domain)
 */

const VERSION = "v1";
const PAGES = `el-manana-pages-${VERSION}`;
const STATIC = `el-manana-static-${VERSION}`;
const ASSETS = `el-manana-assets-${VERSION}`;
const MAX_STATIC_ENTRIES = 300;
/** So lange darf der Server beim Öffnen brauchen, dann kommt die gespeicherte Seite. */
const PAGE_TIMEOUT_MS = 2000;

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
    event.respondWith(networkFirstPage(event));
  } else if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC));
  } else if (url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest" || /\.(png|ico|svg|woff2?)$/.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request, ASSETS));
  }
  // Alles andere (z. B. RSC-Anfragen) geht normal ans Netz.
});

/**
 * Seite aus dem Netz, aber nie lange warten: ohne Internet sofort, bei hängendem Netz nach
 * PAGE_TIMEOUT_MS die gespeicherte Version. Eine späte Antwort landet noch im Cache.
 */
async function networkFirstPage(event) {
  const { request } = event;
  const cache = await caches.open(PAGES);
  const cached = await cachedPage(cache, request);
  if (cached && !self.navigator.onLine) return cached;

  const network = fetch(request);
  event.waitUntil(network.then((response) => storePage(cache, request.url, response.clone())).catch(() => undefined));
  if (!cached) return network.catch(() => offlinePage());

  const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), PAGE_TIMEOUT_MS));
  return Promise.race([network.catch(() => cached), timeout]);
}

async function cachedPage(cache, request) {
  const path = new URL(request.url).pathname;
  return (
    (await cache.match(stripSearch(request.url))) ??
    (path !== "/login" ? await cache.match("/") : undefined) ??
    (await cache.match("/login"))
  );
}

/**
 * Seite erst speichern, wenn auch alle ihre Skripte und Styles gespeichert sind. Sonst würde
 * nach einem Update offline eine Seite geladen, deren Dateien fehlen.
 */
async function storePage(cache, url, response) {
  // Nur echte Seiten speichern, keine Weiterleitungen (sonst landet z. B. /login unter /).
  if (!response.ok || response.redirected) return;
  const html = await response.clone().text();
  const files = new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+\.(?:js|css|woff2)[^"'\\\s<>)]*/g) ?? []);
  const statics = await caches.open(STATIC);
  await Promise.all(
    [...files].map(async (file) => {
      const href = new URL(file.replaceAll("&amp;", "&"), self.location.origin).href;
      if (await statics.match(href)) return;
      const res = await fetch(href);
      if (!res.ok) throw new Error(`${href}: HTTP ${res.status}`);
      await statics.put(href, res);
    }),
  );
  await cache.put(stripSearch(url), response);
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
    await storePage(cache, url, response);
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
