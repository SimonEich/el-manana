"use client";

import { useEffect, useEffectEvent, useState } from "react";

/**
 * Wetter am aktuellen Standort: 4 Tageszeiten mit Emoji und Temperatur.
 * Daten: Open-Meteo (kostenlos, ohne Schlüssel). Der Standort wird auf ~1 km gerundet
 * und nur an Open-Meteo geschickt, nicht an unseren Server.
 */

const SLOTS = [
  { label: "Morgen", hour: 8 },
  { label: "Mittag", hour: 13 },
  { label: "Abend", hour: 18 },
  { label: "Nacht", hour: 22 },
] as const;

const STORE = "el-manana-weather";
const MAX_AGE = 30 * 60 * 1000;

interface Slot {
  label: string;
  emoji: string;
  temp: number;
  text: string;
}

interface Cached {
  at: number;
  day: string;
  slots: Slot[];
}

/** WMO-Wettercode → Emoji und Text (nachts Mond statt Sonne). */
function describe(code: number, night: boolean): { emoji: string; text: string } {
  if (code === 0) return { emoji: night ? "🌙" : "☀️", text: "klar" };
  if (code === 1) return { emoji: night ? "🌙" : "🌤️", text: "überwiegend klar" };
  if (code === 2) return { emoji: night ? "☁️" : "⛅", text: "teils bewölkt" };
  if (code === 3) return { emoji: "☁️", text: "bewölkt" };
  if (code === 45 || code === 48) return { emoji: "🌫️", text: "Nebel" };
  if (code >= 51 && code <= 57) return { emoji: "🌦️", text: "Niesel" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { emoji: "🌧️", text: "Regen" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { emoji: "🌨️", text: "Schnee" };
  if (code >= 95) return { emoji: "⛈️", text: "Gewitter" };
  return { emoji: "🌡️", text: "" };
}

function localDay(): string {
  return new Intl.DateTimeFormat("sv-SE").format(new Date());
}

function readCache(): Cached | null {
  try {
    const c = JSON.parse(localStorage.getItem(STORE) ?? "null") as Cached | null;
    return c && c.day === localDay() ? c : null;
  } catch {
    return null;
  }
}

function position(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, { maximumAge: 60 * 60 * 1000, timeout: 15000 }),
  );
}

async function load(): Promise<Cached> {
  const pos = await position();
  const lat = pos.coords.latitude.toFixed(2);
  const lon = pos.coords.longitude.toFixed(2);
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=temperature_2m,weather_code,is_day&timezone=auto&forecast_days=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Wetter nicht erreichbar (HTTP ${res.status})`);
  const json = (await res.json()) as {
    hourly: { time: string[]; temperature_2m: number[]; weather_code: number[]; is_day: number[] };
  };
  const h = json.hourly;
  const slots = SLOTS.map(({ label, hour }) => {
    const i = h.time.findIndex((t) => Number(t.slice(11, 13)) === hour);
    const { emoji, text } = describe(h.weather_code[i], h.is_day[i] === 0);
    return { label, emoji, temp: Math.round(h.temperature_2m[i]), text };
  });
  const data = { at: Date.now(), day: localDay(), slots };
  localStorage.setItem(STORE, JSON.stringify(data));
  return data;
}

export default function Weather() {
  const [data, setData] = useState<Cached | null>(readCache);
  const [state, setState] = useState<"idle" | "ask" | "denied">("idle");

  async function refresh(fromClick: boolean) {
    const cached = readCache();
    if (cached && Date.now() - cached.at < MAX_AGE && !fromClick) return;
    if (!("geolocation" in navigator)) return;
    // Ohne erteilte Erlaubnis nicht ungefragt nachfragen: erst nach Tipp auf den Knopf.
    if (!fromClick) {
      const perm = await navigator.permissions?.query({ name: "geolocation" }).catch(() => null);
      if (perm && perm.state !== "granted") {
        if (!cached) setState(perm.state === "denied" ? "denied" : "ask");
        return;
      }
    }
    try {
      setData(await load());
      setState("idle");
    } catch (e) {
      if ((e as GeolocationPositionError).code === 1) setState("denied");
    }
  }

  const refreshInBackground = useEffectEvent(() => void refresh(false));

  useEffect(() => {
    // Nach einem Mikrotask, damit kein setState synchron im Effekt läuft.
    void Promise.resolve().then(refreshInBackground);
    const onVisible = () => document.visibilityState === "visible" && refreshInBackground();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  if (!data) {
    if (state === "idle") return null;
    return (
      <button
        type="button"
        onClick={() => void refresh(true)}
        title={state === "denied" ? "Standortzugriff ist im Browser blockiert" : "Wetter für deinen Standort anzeigen"}
        className="rounded-full border border-dashed border-neutral-300 px-2 py-0.5 text-xs text-neutral-500 hover:border-orange-500 hover:text-orange-600 dark:border-neutral-700"
      >
        {state === "denied" ? "📍 Standort blockiert" : "🌦️ Wetter"}
      </button>
    );
  }

  const summary = data.slots.map((s) => `${s.label}: ${s.temp}° ${s.text}`).join(", ");
  return (
    <button
      type="button"
      onClick={() => void refresh(true)}
      title={`${summary} – tippen zum Aktualisieren`}
      aria-label={`Wetter heute. ${summary}`}
      className="flex items-center gap-1.5 rounded-lg px-1 text-xs tabular-nums text-neutral-600 hover:bg-neutral-200/60 sm:gap-2.5 dark:text-neutral-300 dark:hover:bg-neutral-800"
    >
      {data.slots.map((s) => (
        <span key={s.label} className="flex flex-col items-center leading-tight sm:flex-row sm:gap-0.5">
          <span aria-hidden className="text-base leading-none">
            {s.emoji}
          </span>
          <span>{s.temp}°</span>
        </span>
      ))}
    </button>
  );
}
