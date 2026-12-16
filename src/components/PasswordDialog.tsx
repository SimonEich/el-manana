"use client";

import { useState } from "react";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase/client";

/** Passwort für das angemeldete Konto setzen oder ändern. */
export default function PasswordDialog({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`);
      return;
    }
    if (password !== password2) {
      setError("Die beiden Passwörter stimmen nicht überein.");
      return;
    }
    if (!navigator.onLine) {
      setError("Dafür brauchst du Internet.");
      return;
    }
    setBusy(true);
    const { error } = await getSupabase().auth.updateUser({ password });
    setBusy(false);
    if (error) {
      console.error("Passwort ändern fehlgeschlagen", error);
      setError(
        error.code === "same_password"
          ? "Das ist schon dein aktuelles Passwort."
          : error.code === "weak_password"
            ? "Das Passwort ist zu schwach."
            : `Hat nicht geklappt (${error.code ?? error.message}).`,
      );
      return;
    }
    setDone(true);
  }

  const inputClass =
    "rounded-lg border border-black/15 bg-transparent px-3 py-2 font-normal focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:border-white/15";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pw-title"
      className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-neutral-900">
        <h2 id="pw-title" className="mb-4 text-lg font-semibold">
          Passwort festlegen
        </h2>
        {done ? (
          <>
            <p className="mb-4 text-sm">Gespeichert. Ab jetzt meldest du dich mit E-Mail und diesem Passwort an.</p>
            <button type="button" onClick={onClose} className="w-full rounded-lg bg-orange-600 px-4 py-2.5 font-medium text-white hover:bg-orange-700">
              Fertig
            </button>
          </>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Neues Passwort
              <input
                type="password"
                required
                autoFocus
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Wiederholen
              <input
                type="password"
                required
                autoComplete="new-password"
                value={password2}
                onChange={(e) => setPassword2(e.target.value)}
                className={inputClass}
              />
            </label>
            {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
            <div className="mt-1 flex gap-2">
              <button type="button" onClick={onClose} className="flex-1 rounded-lg px-4 py-2.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-lg bg-orange-600 px-4 py-2.5 font-medium text-white hover:bg-orange-700 disabled:opacity-60"
              >
                {busy ? "Speichere …" : "Speichern"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
