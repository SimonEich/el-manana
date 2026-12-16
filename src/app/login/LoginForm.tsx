"use client";

import { use, useState } from "react";
import { browser } from "react-dom";
import { getSupabase } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";

export default function LoginForm() {
  use(browser("Der Login braucht window.location."));
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">(() =>
    new URLSearchParams(window.location.search).has("fehler") ? "error" : "idle",
  );

  const redirectTo = `${window.location.origin}/auth/callback`;

  async function sendMagicLink(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const { error } = await getSupabase().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo },
    });
    setState(error ? "error" : "sent");
  }

  if (!supabaseConfigured) {
    return (
      <p className="rounded-lg bg-amber-100 p-4 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
        Supabase ist noch nicht eingerichtet. Kopiere <code>.env.example</code> nach{" "}
        <code>.env.local</code> und trage URL und Publishable Key ein.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {state === "sent" ? (
        <p className="rounded-lg bg-emerald-100 p-4 text-sm text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-200">
          Link verschickt. Öffne die E-Mail an <strong>{email}</strong> und klicke auf den Link.
        </p>
      ) : (
        <form onSubmit={sendMagicLink} className="flex flex-col gap-2">
          <label htmlFor="email" className="text-sm font-medium">
            E-Mail-Adresse
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-black/15 bg-transparent px-3 py-2 dark:border-white/15"
          />
          <button
            type="submit"
            disabled={state === "sending"}
            className="rounded-lg bg-orange-600 px-4 py-2.5 font-medium text-white hover:bg-orange-700 disabled:opacity-60"
          >
            {state === "sending" ? "Wird gesendet …" : "Login-Link per E-Mail"}
          </button>
        </form>
      )}

      {state === "error" && (
        <p className="text-sm text-red-600 dark:text-red-400">Anmeldung fehlgeschlagen. Bitte noch einmal versuchen.</p>
      )}
    </div>
  );
}
