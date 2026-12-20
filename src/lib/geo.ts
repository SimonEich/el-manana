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

/** Aktuellen Standort holen (fragt ggf. nach Erlaubnis). */
export function currentPosition(): Promise<Pos> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const pos = { lat: Number(p.coords.latitude.toFixed(2)), lon: Number(p.coords.longitude.toFixed(2)) };
        localStorage.setItem(POS_KEY, JSON.stringify(pos));
        window.dispatchEvent(new Event("el-manana-pos"));
        resolve(pos);
      },
      reject,
      { maximumAge: 60 * 60 * 1000, timeout: 15000 },
    ),
  );
}

/** Entfernung in km (Haversine). */
export function distanceKm(a: Pos, b: Pos): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
