"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { currentPosition, distanceKm, geoPermission, lastPosition, mayLocate, MOVED_KM, type Pos } from "./geo";

/**
 * Wellen-Forecast für die nächsten Tage (soweit Daten, bis 16) am nächstgelegenen Meerpunkt (max. 100 km).
 * Daten: Open-Meteo Marine (kostenlos, ohne Schlüssel). Im Landesinneren gibt es keine Anzeige.
 */

export interface SurfDay {
  /** maximale Wellenhöhe in m */
  height: number;
  /** maximale Wellenperiode in s */
  period: number | null;
}

export interface Surf {
  at: number;
  pos: Pos;
  /** Entfernung zum Meerpunkt in km; null = kein Meer im Umkreis von 100 km */
  km: number | null;
  days: Record<string, SurfDay>;
}

const STORE = "el-manana-surf";
const MAX_AGE = 3 * 60 * 60 * 1000;
const RADII = [0, 20, 40, 60, 80, 100];
const BEARINGS = [0, 45, 90, 135, 180, 225, 270, 315];

/** Abstand zwischen zwei Wellenkämmen (Tiefwasser): L = g·T² / 2π ≈ 1,56 · T². */
export function wavelength(period: number): number {
  return Math.round(1.56 * period * period);
}

export function formatHeight(m: number): string {
  return `${m.toLocaleString("de-CH", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} m`;
}

function readCache(): Surf | null {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "null") as Surf | null;
  } catch {
    return null;
  }
}

/** Punkte in Ringen um den Standort (Mitte, dann 20 … 100 km in 8 Richtungen). */
function candidates(p: Pos): Pos[] {
  const out: Pos[] = [];
  for (const r of RADII) {
    for (const b of r === 0 ? [0] : BEARINGS) {
      const rad = (b * Math.PI) / 180;
      const lat = p.lat + (r / 111) * Math.cos(rad);
      const lon = p.lon + (r / (111 * Math.cos((p.lat * Math.PI) / 180))) * Math.sin(rad);
      out.push({ lat: Number(lat.toFixed(2)), lon: Number(lon.toFixed(2)) });
    }
  }
  return out;
}

async function load(pos: Pos): Promise<Surf> {
  const pts = candidates(pos);
  const url =
    `https://marine-api.open-meteo.com/v1/marine?latitude=${pts.map((p) => p.lat).join(",")}` +
    `&longitude=${pts.map((p) => p.lon).join(",")}&daily=wave_height_max,wave_period_max&timezone=auto&forecast_days=16`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Wellen nicht erreichbar (HTTP ${res.status})`);
  const json = (await res.json()) as {
    latitude: number;
    longitude: number;
    daily: { time: string[]; wave_height_max: (number | null)[]; wave_period_max: (number | null)[] };
  }[];

  // Nächster Punkt mit Wellendaten.
  let best: { km: number; d: (typeof json)[number]["daily"] } | null = null;
  for (const loc of json) {
    if (!loc.daily.wave_height_max.some((v) => v !== null)) continue;
    const km = distanceKm(pos, { lat: loc.latitude, lon: loc.longitude });
    if (km <= 100 && (!best || km < best.km)) best = { km, d: loc.daily };
  }
  const days: Record<string, SurfDay> = {};
  if (best) {
    best.d.time.forEach((day, i) => {
      const height = best.d.wave_height_max[i];
      if (height !== null) days[day] = { height, period: best.d.wave_period_max[i] };
    });
  }
  const data: Surf = { at: Date.now(), pos, km: best ? Math.round(best.km) : null, days };
  localStorage.setItem(STORE, JSON.stringify(data));
  return data;
}

let pending: { pos: Pos; promise: Promise<Surf> } | null = null;

/**
 * Wellen für den zuletzt bekannten Standort: aus dem Speicher, solange sie frisch sind und
 * man nicht umgezogen ist, sonst neu geladen. null = noch kein Standort bekannt.
 */
export async function surfHere(): Promise<Surf | null> {
  const pos = lastPosition();
  if (!pos) return null;
  const cached = readCache();
  // Im Landesinneren ändert sich nichts, solange man nicht umzieht: 24 h statt 3 h.
  const maxAge = cached?.km === null ? 24 * 60 * 60 * 1000 : MAX_AGE;
  if (cached && distanceKm(cached.pos, pos) <= MOVED_KM && Date.now() - cached.at < maxAge) return cached;
  if (pending && distanceKm(pending.pos, pos) <= MOVED_KM) return pending.promise;
  const promise = load(pos).finally(() => {
    if (pending?.promise === promise) pending = null;
  });
  pending = { pos, promise };
  return promise;
}

/**
 * Wellen-Forecast am aktuellen Standort. Fragt nie von sich aus zum ersten Mal nach dem
 * Standort: das passiert nur über den Knopf beim Wetter.
 */
export function useSurf(): Surf | null {
  const [surf, setSurf] = useState<Surf | null>(readCache);

  const refresh = useEffectEvent(async () => {
    if ((await geoPermission()) === "denied") return;
    try {
      const next = await surfHere();
      if (next) setSurf(next);
    } catch {
      // Offline: alten Stand behalten, aber nicht die Wellen eines anderen Ortes zeigen.
      const pos = lastPosition();
      const cached = readCache();
      if (pos && cached && distanceKm(cached.pos, pos) > MOVED_KM) setSurf(null);
    }
  });

  /** Standort auffrischen; ein neuer Standort meldet sich über das Ereignis. */
  const locate = useEffectEvent(async () => {
    if (await mayLocate()) await currentPosition().catch(() => null);
    await refresh();
  });

  useEffect(() => {
    void Promise.resolve().then(locate);
    const onPos = () => void refresh();
    const onVisible = () => document.visibilityState === "visible" && void locate();
    window.addEventListener("el-manana-pos", onPos);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("el-manana-pos", onPos);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return surf && surf.km !== null ? surf : null;
}
