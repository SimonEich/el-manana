"use client";

import { use, useState } from "react";
import { browser } from "react-dom";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";

type Mode = "login" | "signup";

export default function LoginForm() {
  use(browser("Der Login braucht window.location."));
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).has("fehler")
      ? "Anmeldung fehlgeschlagen. Bitte mit E-Mail und Passwort anmelden."
      : null,
  );
  const [info, setInfo] = useState<string | null>(null);

  if (!supabaseConfigured) {
    return (
      <p className="rounded-lg bg-amber-100 p-4 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
        Supabase ist noch nicht eingerichtet. Kopiere <code>.env.example</code> nach{" "}
        <code>.env.local</code> und trage URL und Publishable Key ein.
      </p>
    );
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setInfo(null);
    setPassword2("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (mode === "signup") {
      if (password.length < MIN_PASSWORD_LENGTH) {
        setError(`Das Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen haben.`);
        return;
      }
      if (password !== password2) {
        setError("Die beiden Passwörter stimmen nicht überein.");
        return;
      }
    }

    setBusy(true);
    const supabase = getSupabase();
    const credentials = { email: email.trim(), password };
    const { data, error } =
      mode === "login"
        ? await supabase.auth.signInWithPassword(credentials)
        : await supabase.auth.signUp(credentials);
    setBusy(false);

    if (error) {
      console.error("Anmeldung fehlgeschlagen", error);
      setError(explain(error.code ?? error.message, mode));
      return;
    }
    if (!data.session) {
      // Konto angelegt, aber Supabase verlangt noch eine Bestätigung per Mail.
      setMode("login");
      setPassword2("");
      setInfo(
        "Konto angelegt, aber Supabase verlangt noch eine E-Mail-Bestätigung. Schalte in Supabase unter " +
          "Authentication → Sign In / Providers → Email „Confirm email“ aus und melde dich dann an.",
      );
      return;
    }
    window.location.replace("/");
  }

  const inputClass =
    "rounded-lg border border-black/15 bg-transparent px-3 py-2 font-normal focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:border-white/15";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1 rounded-xl bg-neutral-200/60 p-1 text-sm dark:bg-neutral-800/60" role="tablist">
        {(["login", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => switchMode(m)}
            className={`flex-1 rounded-lg px-3 py-1.5 font-medium ${
              mode === m ? "bg-white shadow-sm dark:bg-neutral-900" : "text-neutral-600 dark:text-neutral-400"
            }`}
          >
            {m === "login" ? "Anmelden" : "Konto erstellen"}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          E-Mail-Adresse
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Passwort
          <input
            type="password"
            required
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </label>
        {mode === "signup" && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Passwort wiederholen
            <input
              type="password"
              required
              autoComplete="new-password"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              className={inputClass}
            />
          </label>
        )}
        <button
          type="submit"
          disabled={busy}
          className="mt-1 rounded-lg bg-orange-600 px-4 py-2.5 font-medium text-white hover:bg-orange-700 disabled:opacity-60"
        >
          {busy ? "Einen Moment …" : mode === "login" ? "Anmelden" : "Konto erstellen"}
        </button>
      </form>

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {info && (
        <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
          {info}
        </p>
      )}
      {mode === "login" && (
        <p className="text-xs text-neutral-500">
          Konto früher per Mail-Link erstellt? Dann hat es noch kein Passwort. Setze es in der App über „Passwort“ oben
          rechts, solange du dort noch angemeldet bist.
        </p>
      )}
    </div>
  );
}

/** Fehlercodes von Supabase in verständliche Hinweise übersetzen. */
function explain(reason: string, mode: Mode): string {
  const r = reason.toLowerCase();
  if (r.includes("invalid_credentials") || r.includes("invalid login"))
    return "E-Mail oder Passwort stimmt nicht.";
  if (r.includes("email_not_confirmed"))
    return "Die E-Mail ist noch nicht bestätigt. In Supabase „Confirm email“ ausschalten oder den Nutzer dort bestätigen.";
  if (r.includes("user_already_exists") || r.includes("already registered"))
    return "Für diese E-Mail gibt es schon ein Konto. Wechsle zu „Anmelden“.";
  if (r.includes("weak_password") || r.includes("password should"))
    return `Das Passwort ist zu schwach. Nimm mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`;
  if (r.includes("signup_disabled") || r.includes("signups not allowed"))
    return "Neue Konten sind in Supabase gerade abgeschaltet.";
  if (r.includes("rate") || r.includes("429")) return "Zu viele Versuche. Bitte kurz warten.";
  return `${mode === "login" ? "Anmeldung" : "Registrierung"} fehlgeschlagen (${reason}).`;
}
