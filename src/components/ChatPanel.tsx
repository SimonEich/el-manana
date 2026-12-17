"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { syncNow } from "@/lib/sync";

interface ToolUse {
  title: string;
  writes: boolean;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  tools?: ToolUse[];
  error?: string;
}

const SUGGESTIONS = [
  "Was steht heute an?",
  "Plane meine nächste Woche",
  "Wochenrückblick",
  "Schätze die Größen meiner offenen Aufgaben",
];

const storageKey = (userId: string) => `el-manana-chat:${userId}`;

function loadHistory(userId: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    return raw ? (JSON.parse(raw) as ChatMessage[]) : [];
  } catch {
    return [];
  }
}

/** KI-Chat als Seitenleiste. Die KI arbeitet über dieselben Werkzeuge wie der Claude-Connector. */
export default function ChatPanel({
  userId,
  onClose,
  onOpenConnect,
}: {
  userId: string;
  onClose: () => void;
  onOpenConnect: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadHistory(userId));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Verlauf lokal speichern (nur fertige Nachrichten).
  useEffect(() => {
    if (busy) return;
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(messages.slice(-60)));
    } catch {
      /* Speicher voll – egal */
    }
  }, [messages, busy, userId]);

  // Immer ans Ende scrollen.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  // Escape schließt.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Abbrechen, wenn das Fenster geschlossen wird.
  useEffect(() => () => abortRef.current?.abort(), []);

  const updateLast = (fn: (m: ChatMessage) => ChatMessage) =>
    setMessages((prev) => [...prev.slice(0, -1), fn(prev[prev.length - 1])]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    if (!navigator.onLine) {
      setMessages((prev) => [
        ...prev,
        { role: "user", content },
        { role: "assistant", content: "", error: "Du bist offline – der Chat braucht Internet." },
      ]);
      setInput("");
      return;
    }

    const history = [...messages, { role: "user" as const, content }];
    setMessages([...history, { role: "assistant", content: "", tools: [] }]);
    setInput("");
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let changed = false;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: history
            .filter((m) => !m.error && m.content.trim())
            .map((m) => ({ role: m.role, content: m.content.trim() })),
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `Fehler ${res.status}`);
      }

      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.type === "text") updateLast((m) => ({ ...m, content: m.content + ev.text }));
          else if (ev.type === "tool")
            updateLast((m) => ({ ...m, tools: [...(m.tools ?? []), { title: ev.title, writes: ev.writes }] }));
          else if (ev.type === "error") updateLast((m) => ({ ...m, error: ev.message }));
          else if (ev.type === "done") changed = ev.changed;
        }
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") updateLast((m) => ({ ...m, error: "Abgebrochen." }));
      else updateLast((m) => ({ ...m, error: (e as Error).message }));
    } finally {
      updateLast((m) => ({ ...m, content: m.content.trim() }));
      setBusy(false);
      abortRef.current = null;
      // Änderungen der KI sofort holen (Realtime macht das sonst auch, nur etwas später).
      if (changed) syncNow().catch(() => undefined);
    }
  }

  function clear() {
    if (busy) return;
    setMessages([]);
    localStorage.removeItem(storageKey(userId));
  }

  const appendSpoken = useCallback((text: string) => {
    setInput((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
    inputRef.current?.focus();
  }, []);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onPointerDown={onClose}>
      <aside
        className="flex h-full w-full max-w-md flex-col bg-white shadow-xl dark:bg-neutral-900"
        onPointerDown={(e) => e.stopPropagation()}
        aria-label="KI-Chat"
      >
        <header className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
          <h2 className="font-semibold">KI-Assistent</h2>
          <div className="flex items-center gap-3 text-sm">
            <button
              type="button"
              onClick={onOpenConnect}
              className="text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
              title="El Mañana als Connector in claude.ai nutzen"
            >
              Mit Claude.ai verbinden
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={clear}
                disabled={busy}
                className="text-neutral-500 hover:text-neutral-800 disabled:opacity-40 dark:hover:text-neutral-200"
              >
                Neu
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Schließen"
              className="text-lg leading-none text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
            >
              ×
            </button>
          </div>
        </header>

        <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {messages.length === 0 && (
            <div className="space-y-3 text-sm text-neutral-500">
              <p>
                Frag mich nach deinen Aufgaben und Notizen, oder lass mich planen. Ich kann Aufgaben anlegen, verschieben,
                Größen schätzen und Notizen schreiben. Änderungen lassen sich mit „mach das rückgängig“ zurücknehmen.
              </p>
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-full border border-neutral-300 px-3 py-1 text-neutral-700 hover:border-orange-400 hover:text-orange-700 dark:border-neutral-700 dark:text-neutral-300 dark:hover:text-orange-400"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) => (
            <Bubble key={i} message={m} pending={busy && i === messages.length - 1} />
          ))}
        </div>

        <form
          className="flex items-end gap-2 border-t border-neutral-200 p-3 dark:border-neutral-800"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={Math.min(5, Math.max(1, input.split("\n").length))}
            placeholder="Nachricht an die KI …"
            className="min-h-10 flex-1 resize-none rounded-lg border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-orange-400 dark:border-neutral-700"
          />
          <MicButton onText={appendSpoken} disabled={busy} />
          {busy ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="h-10 rounded-lg bg-neutral-200 px-3 text-sm font-medium dark:bg-neutral-800"
            >
              Stopp
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="h-10 rounded-lg bg-orange-600 px-3 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-40"
            >
              Senden
            </button>
          )}
        </form>
      </aside>
    </div>
  );
}

function Bubble({ message, pending }: { message: ChatMessage; pending: boolean }) {
  if (message.role === "user") {
    return (
      <div className="ml-10 whitespace-pre-wrap rounded-2xl rounded-br-sm bg-orange-600 px-3 py-2 text-sm text-white">
        {message.content}
      </div>
    );
  }
  return (
    <div className="mr-6 space-y-2">
      {message.tools && message.tools.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {message.tools.map((t, i) => (
            <span
              key={i}
              className={`rounded-full px-2 py-0.5 text-xs ${
                t.writes
                  ? "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300"
                  : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
              }`}
            >
              {t.title}
            </span>
          ))}
        </div>
      )}
      {(message.content || pending) && (
        <div className="rounded-2xl rounded-bl-sm bg-neutral-100 px-3 py-2 text-sm dark:bg-neutral-800">
          {message.content ? <RichText text={message.content} /> : <span className="animate-pulse text-neutral-500">denkt nach …</span>}
        </div>
      )}
      {message.error && <p className="text-sm text-red-600 dark:text-red-400">{message.error}</p>}
    </div>
  );
}

/** Ganz einfache Darstellung: Absätze, Listen, **fett** und *kursiv*. */
function RichText({ text }: { text: string }) {
  const bold = (line: string): ReactNode[] =>
    line.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((part, i) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : part.startsWith("*") && part.endsWith("*") && part.length > 2 ? (
        <em key={i}>{part.slice(1, -1)}</em>
      ) : (
        part
      ),
    );
  return (
    <div className="space-y-1">
      {text.split("\n").map((raw, i) => {
        const line = raw.replace(/^#{1,6}\s+/, "");
        if (!line.trim()) return <div key={i} className="h-1" />;
        const item = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
        if (item)
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="text-neutral-400">•</span>
              <span>{bold(item[1])}</span>
            </div>
          );
        return <p key={i}>{bold(line)}</p>;
      })}
    </div>
  );
}

// --- Spracheingabe (Web Speech API; Chrome, Safari, Edge) ---

interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

function getRecognition(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function MicButton({ onText, disabled }: { onText: (text: string) => void; disabled: boolean }) {
  const [supported] = useState(() => getRecognition() !== null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<Recognition | null>(null);

  useEffect(() => () => recRef.current?.stop(), []);

  if (!supported) return null;

  function toggle() {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const Ctor = getRecognition();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "de-CH";
    rec.interimResults = false;
    rec.continuous = true;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) onText(r[0].transcript.trim());
      }
    };
    rec.onerror = (e) => {
      setError(e.error === "not-allowed" ? "Mikrofon nicht erlaubt" : "Spracheingabe fehlgeschlagen");
      setListening(false);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setError(null);
    setListening(true);
    rec.start();
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={disabled}
      title={error ?? (listening ? "Aufnahme stoppen" : "Diktieren")}
      aria-label={listening ? "Aufnahme stoppen" : "Diktieren"}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border text-sm disabled:opacity-40 ${
        listening
          ? "animate-pulse border-red-500 bg-red-500 text-white"
          : error
            ? "border-red-400 text-red-600"
            : "border-neutral-300 text-neutral-600 hover:border-orange-400 dark:border-neutral-700 dark:text-neutral-300"
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
      </svg>
    </button>
  );
}
