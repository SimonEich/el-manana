/**
 * Standort für Wetter und Wellen: auf ~1 km gerundet (2 Nachkommastellen),
 * nur lokal auf dem Gerät gemerkt und nie an unseren Server geschickt.
 */

export interface Pos {
  lat: number;
  lon: number;
}

const POS_KEY = "el-manana-pos";

export function lastPosition(): Pos | null {
  try {
    return JSON.parse(localStorage.getItem(POS_KEY) ?? "null") as Pos | null;
  } catch {
    return null;
  }
}

/** Erlaubnis abfragen, ohne den Nutzer zu fragen. */
export async function geoPermission(): Promise<PermissionState | "unsupported"> {
  if (!("geolocation" in navigator)) return "unsupported";
  const perm = await navigator.permissions?.query({ name: "geolocation" }).catch(() => null);
  return perm?.state ?? "prompt";
}

/** In dieser Sitzung abgelehnt: im Hintergrund nicht noch einmal fragen. */
let refused = false;
let pending: Promise<Pos> | null = null;

/**
 * Darf der Standort im Hintergrund geholt werden? Safari meldet oft "prompt", obwohl der Nutzer
 * zugestimmt hat. Darum zählt auch, dass er den Standort auf diesem Gerät schon einmal freigegeben hat.
 */
export async function mayLocate(): Promise<boolean> {
  const perm = await geoPermission();
  return perm === "granted" || (perm === "prompt" && !refused && lastPosition() !== null);
}

/**
 * Aktuellen Standort holen (fragt ggf. nach Erlaubnis). Höchstens 5 Minuten alt,
 * mit `fresh` immer neu bestimmt. Gleichzeitige Aufrufe teilen sich eine Abfrage.
 */
export function currentPosition(fresh = false): Promise<Pos> {
  if (pending && !fresh) return pending;
  const request = new Promise<Pos>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => {
        refused = false;
        const pos = { lat: Number(p.coords.latitude.toFixed(2)), lon: Number(p.coords.longitude.toFixed(2)) };
        localStorage.setItem(POS_KEY, JSON.stringify(pos));
        window.dispatchEvent(new Event("el-manana-pos"));
        resolve(pos);
      },
      (e) => {
        if (e.code === 1) refused = true;
        reject(e);
      },
      { maximumAge: fresh ? 0 : 5 * 60 * 1000, timeout: 15000 },
    ),
  ).finally(() => {
    if (pending === request) pending = null;
  });
  pending = request;
  return request;
}

/** Ab dieser Entfernung (km) gelten Wetter und Wellen als veraltet. */
export const MOVED_KM = 5;

/** Entfernung in km (Haversine). */
export function distanceKm(a: Pos, b: Pos): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
