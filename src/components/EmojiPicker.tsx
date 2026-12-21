"use client";

import { useCallback, useRef, useState } from "react";
import { useDismiss } from "./useDismiss";

const SETS: Record<string, string[]> = {
  projekte: ["📁", "🚀", "🏗️", "💼", "🧾", "📊", "🛠️", "⚙️", "🔧", "💡", "🎯", "📣", "🧪", "🖥️", "📦", "🏠", "🎄", "🎁", "✈️", "🌍", "📚", "🎓", "❤️", "⭐"],
  sport: ["🏃", "🦍", "🏋️", "🦵", "🙌", "💪", "🔥", "🤸", "🚴", "🏊", "🧘", "😴", "🧗", "🎾", "⚽", "🏀", "⛷️", "🏂", "🥊", "🚣", "🏌️", "🤾", "🛹", "🥾"],
};

/**
 * Emoji wählen: Vorschläge oder ein beliebiges Emoji über die Tastatur einfügen.
 * Zeigt das aktuelle Emoji als Knopf; ein Klick öffnet die Auswahl.
 */
export default function EmojiPicker({
  value,
  onChange,
  set = "projekte",
  size = "text-3xl",
  onReset,
  label = "Emoji wählen",
}: {
  value: string;
  onChange: (emoji: string) => void;
  set?: keyof typeof SETS;
  size?: string;
  onReset?: () => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  function pick(emoji: string) {
    onChange(emoji);
    setOpen(false);
    setCustom("");
  }

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={label}
        title={label}
        className={`emoji rounded-xl leading-none hover:bg-neutral-200/60 dark:hover:bg-neutral-800 ${size}`}
      >
        {value}
      </button>
      {open && (
        <div className="absolute left-0 z-30 mt-2 w-72 rounded-xl border border-black/10 bg-white p-3 shadow-xl dark:border-white/10 dark:bg-neutral-900">
          <div className="grid grid-cols-8 gap-1">
            {SETS[set].map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => pick(e)}
                className={`emoji rounded-md p-1 text-xl hover:bg-orange-500/15 ${e === value ? "bg-orange-500/20" : ""}`}
              >
                {e}
              </button>
            ))}
          </div>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(ev) => {
              ev.preventDefault();
              const first = [...new Intl.Segmenter().segment(custom.trim())][0]?.segment;
              if (first) pick(first);
            }}
          >
            <input
              value={custom}
              onChange={(ev) => setCustom(ev.target.value)}
              placeholder="Eigenes Emoji …"
              aria-label="Eigenes Emoji eingeben"
              className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-transparent px-2 py-1 text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
            />
            <button type="submit" className="rounded-lg bg-orange-600 px-2 py-1 text-sm font-medium text-white hover:bg-orange-700">
              OK
            </button>
          </form>
          <p className="mt-1 text-[11px] text-neutral-500">Handy: Emoji-Tastatur, Mac: Ctrl + Cmd + Leertaste</p>
          {onReset && (
            <button
              type="button"
              onClick={() => {
                onReset();
                setOpen(false);
              }}
              className="mt-2 text-xs text-neutral-500 underline"
            >
              Standard-Emoji
            </button>
          )}
        </div>
      )}
    </div>
  );
}
