"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { currentPosition, distanceKm, geoPermission, lastPosition, mayLocate, MOVED_KM, type Pos } from "@/lib/geo";
import { formatHeight, surfHere, useSurf, wavelength } from "@/lib/surf";

/**
 * Wetter am aktuellen Standort für den gewählten Tag: 5 Tageszeiten mit Emoji und Temperatur.
 * Daten: Open-Meteo (kostenlos, ohne Schlüssel). Der Standort wird auf ~1 km gerundet
 * und nur an Open-Meteo geschickt, nicht an unseren Server.
 */

/** Tageszeiten mit kleinem Symbol, damit man sie ohne Beschriftung erkennt. */
const SLOTS = [
  { label: "Nacht", icon: "🌃", hour: 3 },
  { label: "Morgen", icon: "🌅", hour: 8 },
  { label: "Mittag", icon: "🕛", hour: 13 },
  { label: "Abend", icon: "🌇", hour: 18 },
  { label: "Nacht", icon: "🌃", hour: 23 },
] as const;

const STORE = "el-manana-weather-v3";
const MAX_AGE = 30 * 60 * 1000;
/** Open-Meteo liefert bis 16 Tage voraus; dazu ein paar Tage zurück. */
const FORECAST_DAYS = 16;
const PAST_DAYS = 3;

interface Slot {
  label: string;
  icon: string;
  hour: number;
  emoji: string;
  temp: number;
  text: string;
}

interface Cached {
  at: number;
  /** Ort der Daten (fehlt in älteren Speicherständen) */
  pos?: Pos;
  days: Record<string, Slot[]>;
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

function readCache(): Cached | null {
  try {
    const c = JSON.parse(localStorage.getItem(STORE) ?? "null") as Cached | null;
    return c?.days ? c : null;
  } catch {
    return null;
  }
}

async function load(pos: Pos): Promise<Cached> {
  const { lat, lon } = pos;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=temperature_2m,weather_code,is_day&timezone=auto` +
    `&forecast_days=${FORECAST_DAYS}&past_days=${PAST_DAYS}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Wetter nicht erreichbar (HTTP ${res.status})`);
  const json = (await res.json()) as {
    hourly: {
      time: string[];
      temperature_2m: (number | null)[];
      weather_code: (number | null)[];
      is_day: number[];
    };
  };
  const h = json.hourly;
  const index = new Map(h.time.map((t, i) => [t, i]));
  const days: Record<string, Slot[]> = {};
  for (const day of new Set(h.time.map((t) => t.slice(0, 10)))) {
    const slots: Slot[] = [];
    for (const { label, icon, hour } of SLOTS) {
      const i = index.get(`${day}T${String(hour).padStart(2, "0")}:00`);
      if (i === undefined || h.temperature_2m[i] == null || h.weather_code[i] == null) continue;
      const { emoji, text } = describe(h.weather_code[i], h.is_day[i] === 0);
      slots.push({ label, icon, hour, emoji, temp: Math.round(h.temperature_2m[i]), text });
    }
    if (slots.length === SLOTS.length) days[day] = slots;
  }
  const data = { at: Date.now(), pos, days };
  localStorage.setItem(STORE, JSON.stringify(data));
  return data;
}

export default function Weather({ day }: { day: string }) {
  const [data, setData] = useState<Cached | null>(readCache);
  const [state, setState] = useState<"idle" | "ask" | "denied">("idle");
  const [notice, setNotice] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const surf = useSurf();

  async function refresh(fromClick: boolean) {
    const cached = readCache();
    // Ohne erteilte Erlaubnis nicht ungefragt nachfragen: erst nach Tipp auf den Knopf.
    if (!fromClick && !(await mayLocate())) {
      const perm = await geoPermission();
      if (perm !== "unsupported" && !cached) setState(perm === "denied" ? "denied" : "ask");
      return;
    }
    if (fromClick) {
      setNotice("Wird bestimmt …");
      setLocating(true);
    }
    let pos: Pos | null;
    let problem = "";
    try {
      pos = await currentPosition(fromClick);
    } catch (e) {
      const blocked = (e as GeolocationPositionError).code === 1;
      if (blocked) setState("denied");
      problem = blocked ? "Standort ist blockiert" : "Standort nicht gefunden";
      pos = lastPosition();
    }
    try {
      const fresh = cached?.pos && pos && distanceKm(cached.pos, pos) <= MOVED_KM && Date.now() - cached.at < MAX_AGE;
      if (pos && (fromClick || !fresh)) {
        setData(await load(pos));
        if (!problem) setState("idle");
      }
    } catch {
      problem ||= "Wetter gerade nicht erreichbar";
    }
    if (!fromClick) return;
    setLocating(false);
    if (problem) return setNotice(`⚠️ ${problem}${cached ? ", letzter Stand bleibt" : ""}`);
    const sea = await surfHere().catch(() => undefined);
    const time = new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" });
    setNotice(
      sea === undefined
        ? "⚠️ Wellen gerade nicht erreichbar"
        : `Aktualisiert ${time}${sea?.km === null ? " · kein Meer im Umkreis von 100 km" : ""}`,
    );
  }

  const refreshInBackground = useEffectEvent(() => void refresh(false));

  useEffect(() => {
    // Nach einem Mikrotask, damit kein setState synchron im Effekt läuft.
    void Promise.resolve().then(refreshInBackground);
    const onVisible = () => document.visibilityState === "visible" && refreshInBackground();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const slots = data?.days[day];

  if (!data) {
    if (state === "idle") return null;
    return (
      <div className="-mt-4 flex justify-center">
        <button
          type="button"
          onClick={() => void refresh(true)}
          title={state === "denied" ? "Standortzugriff ist im Browser blockiert" : "Wetter für deinen Standort anzeigen"}
          className="rounded-full border border-dashed border-neutral-300 px-3 py-1 text-xs text-neutral-500 hover:border-orange-500 hover:text-orange-600 dark:border-neutral-700"
        >
          {state === "denied" ? "📍 Standort blockiert" : "🌦️ Wetter anzeigen"}
        </button>
      </div>
    );
  }
  // Ausserhalb der Vorhersage (zu weit weg oder zu lange her): nichts anzeigen.
  if (!slots) return null;

  const wave = surf?.days[day];
  const waveText = wave
    ? `Wellen bis ${formatHeight(wave.height)}` +
      (wave.period ? `, Periode ${Math.round(wave.period)} s, Abstand ca. ${wavelength(wave.period)} m` : "") +
      `, Meerpunkt ${surf!.km} km entfernt`
    : "";
  const summary =
    slots.map((s) => `${s.label} (${s.hour} Uhr): ${s.temp}° ${s.text}`).join(", ") + (wave ? `. ${waveText}` : "");
  return (
    <div className="-mt-4 flex flex-col items-center gap-1">
    <button
      type="button"
      onClick={() => void refresh(true)}
      disabled={locating}
      title={`${summary} – tippen zum Aktualisieren`}
      aria-label={`Wetter. ${summary}`}
      className="grid w-full grid-cols-5 rounded-xl bg-neutral-100 px-2 py-2 text-sm tabular-nums text-neutral-700 hover:bg-neutral-200/70 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
    >
      {slots.map((s) => (
        <span key={s.hour} className="flex flex-col items-center gap-0.5 leading-tight">
          <span aria-hidden className="text-[10px] text-neutral-500">
            <span className="emoji">{s.icon}</span> <span className="hidden sm:inline">{s.label}</span>
          </span>
          <span aria-hidden className="emoji text-xl leading-none">
            {s.emoji}
          </span>
          <span>{s.temp}°</span>
        </span>
      ))}
      {wave && (
        <span className="col-span-5 mt-2 border-t border-neutral-200 pt-1.5 text-xs text-sky-700 dark:border-neutral-800 dark:text-sky-400">
          🌊 {formatHeight(wave.height)}
          {wave.period && (
            <>
              {" "}· ↔ {wavelength(wave.period)} m · {Math.round(wave.period)} s
            </>
          )}
          <span className="text-neutral-500"> · Meer {surf!.km} km</span>
        </span>
      )}
    </button>
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-neutral-500">
        <button
          type="button"
          onClick={() => void refresh(true)}
          disabled={locating}
          className="rounded-full border border-neutral-300 px-2.5 py-0.5 hover:border-orange-500 hover:text-orange-600 disabled:opacity-50 dark:border-neutral-700"
        >
          📍 Standort erneuern
        </button>
        <span role="status">{notice}</span>
      </div>
    </div>
  );
}
