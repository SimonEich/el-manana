"use client";

import { useEffect } from "react";

/** Registriert den Service Worker (nur im Production-Build) und lässt die geladenen App-Dateien für offline speichern. */
export default function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    const sendLoadedFiles = (worker: ServiceWorker | null) => {
      if (!worker) return;
      const urls = new Set<string>();
      for (const entry of performance.getEntriesByType("resource")) urls.add(entry.name);
      document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((s) => urls.add(s.src));
      document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"], link[rel="preload"]').forEach((l) => urls.add(l.href));
      worker.postMessage({ type: "CACHE_URLS", urls: [...urls] });
    };

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => sendLoadedFiles(reg.active))
      .catch((err) => console.warn("Service Worker konnte nicht registriert werden", err));
  }, []);

  return null;
}
