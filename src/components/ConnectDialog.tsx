"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

interface TokenRow {
  id: string;
  name: string;
  token_hint: string;
  created_at: string;
  last_used_at: string | null;
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fmt(ts: string | null) {
  return ts ? new Date(ts).toLocaleString("de-CH", { dateStyle: "short", timeStyle: "short" }) : "noch nie";
}

/** Schlüssel für den Claude-Connector erzeugen, anzeigen und widerrufen. */
export default function ConnectDialog({ onClose }: { onClose: () => void }) {
  const [tokens, setTokens] = useState<TokenRow[] | null>(null);
  const [newUrl, setNewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getSupabase()
      .from("api_tokens")
      .select("id, name, token_hint, created_at, last_used_at")
      .is("revoked_at", null)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) setError(error.code === "42P01" || error.code === "PGRST205" ? "Die Tabelle fehlt noch: bitte supabase/migrations/0002_ai.sql in Supabase ausführen." : error.message);
        else setTokens(data as TokenRow[]);
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function create() {
    setBusy(true);
    setError(null);
    const token = randomToken();
    const { error } = await getSupabase()
      .from("api_tokens")
      .insert({ name: "Claude", token_hash: await sha256Hex(token), token_hint: token.slice(-4) });
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    setNewUrl(`${window.location.origin}/api/mcp/${token}`);
    setCopied(false);
    setReload((r) => r + 1);
  }

  async function revoke(id: string) {
    if (!confirm("Schlüssel widerrufen? Claude hat danach keinen Zugriff mehr über diesen Connector.")) return;
    const { error } = await getSupabase().from("api_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", id);
    if (error) setError(error.message);
    setReload((r) => r + 1);
  }

  async function copy() {
    if (!newUrl) return;
    await navigator.clipboard.writeText(newUrl);
    setCopied(true);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-title"
      className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl dark:bg-neutral-900">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id="connect-title" className="text-lg font-semibold">
            Mit Claude verbinden
          </h2>
          <button type="button" onClick={onClose} aria-label="Schließen" className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200">
            ✕
          </button>
        </div>

        <p className="mb-4 text-sm text-neutral-600 dark:text-neutral-400">
          Damit kann Claude deine Aufgaben lesen, verteilen, schätzen, umformulieren und deine Notizen durchsuchen.
          Jede Änderung lässt sich rückgängig machen („mach das rückgängig“).
        </p>

        {newUrl ? (
          <div className="mb-5 rounded-xl border border-orange-300 bg-orange-50 p-4 text-sm dark:border-orange-900 dark:bg-orange-950/30">
            <p className="mb-2 font-medium">Deine Connector-URL – nur jetzt sichtbar:</p>
            <code className="mb-3 block break-all rounded-lg bg-white p-2 text-xs dark:bg-neutral-950">{newUrl}</code>
            <button type="button" onClick={copy} className="rounded-lg bg-orange-600 px-3 py-1.5 font-medium text-white hover:bg-orange-700">
              {copied ? "Kopiert ✓" : "URL kopieren"}
            </button>
            <ol className="mt-4 list-decimal space-y-1 pl-5 text-neutral-700 dark:text-neutral-300">
              <li>claude.ai → Einstellungen → Connectors → „Custom Connector hinzufügen“</li>
              <li>Name: El Mañana, URL: die kopierte URL einfügen → Hinzufügen</li>
              <li>Im Chat über „+“ / Werkzeuge den Connector „El Mañana“ einschalten</li>
            </ol>
            <p className="mt-3 text-xs text-neutral-500">Die URL ist wie ein Passwort: nicht weitergeben.</p>
          </div>
        ) : (
          <button
            type="button"
            onClick={create}
            disabled={busy || tokens === null}
            className="mb-5 w-full rounded-lg bg-orange-600 px-4 py-2.5 font-medium text-white hover:bg-orange-700 disabled:opacity-60"
          >
            {busy ? "Erzeuge …" : "Neue Connector-URL erzeugen"}
          </button>
        )}

        {error && <p className="mb-4 text-sm text-red-600 dark:text-red-400">{error}</p>}

        <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">Aktive Schlüssel</h3>
        {tokens?.length === 0 && <p className="text-sm text-neutral-400">Noch keiner.</p>}
        <ul className="flex flex-col gap-2">
          {tokens?.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-lg border border-black/10 px-3 py-2 text-sm dark:border-white/10">
              <span className="flex-1">
                {t.name} <span className="font-mono text-neutral-400">…{t.token_hint}</span>
                <span className="block text-xs text-neutral-500">
                  erstellt {fmt(t.created_at)} · zuletzt benutzt {fmt(t.last_used_at)}
                </span>
              </span>
              <button type="button" onClick={() => revoke(t.id)} className="text-xs text-red-600 hover:underline dark:text-red-400">
                Widerrufen
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
