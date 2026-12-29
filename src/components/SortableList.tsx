"use client";

import { useEffect, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

export interface DragProps {
  style: CSSProperties;
  dragging: boolean;
  /** Auf den Griff (button) legen: ziehen mit Maus/Finger oder Pfeiltasten. */
  handle: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  };
}

interface Drag {
  index: number;
  /** Zeigerposition beim Start, in Seitenkoordinaten (Scrollen zählt mit) */
  startY: number;
  clientY: number;
  scrollY: number;
  /** Oberkante und Unterkante aller Zeilen beim Start, in Seitenkoordinaten */
  rows: { top: number; bottom: number }[];
  gap: number;
}

/** So nah am Bildschirmrand (px) scrollt die Seite beim Ziehen mit. */
const EDGE = 70;

/**
 * Liste mit Drag & Drop über Pointer-Events (Maus und Touch), auch für unterschiedlich hohe Zeilen.
 * Die gezogene Zeile folgt dem Finger, die anderen rücken nach; beim Loslassen wird gespeichert.
 * renderRow muss genau ein <li> liefern.
 */
export default function SortableList<T>({
  items,
  onMove,
  renderRow,
  className = "flex flex-col gap-2",
}: {
  items: T[];
  onMove: (from: number, to: number) => void;
  renderRow: (item: T, index: number, drag: DragProps) => React.ReactNode;
  className?: string;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dy = drag ? drag.clientY + drag.scrollY - drag.startY : 0;

  // Zielposition: eine Zeile gilt als überholt, sobald die vordere Kante ihre Mitte erreicht.
  const target = (() => {
    if (!drag) return -1;
    const own = drag.rows[drag.index];
    let t = drag.index;
    drag.rows.forEach((r, i) => {
      const mid = (r.top + r.bottom) / 2;
      if (i > drag.index && own.bottom + dy > mid) t++;
      if (i < drag.index && own.top + dy < mid) t--;
    });
    return t;
  })();

  // Am Bildschirmrand mitscrollen, solange gezogen wird.
  const active = drag !== null;
  const edge = !drag ? 0 : drag.clientY < EDGE ? -1 : drag.clientY > window.innerHeight - EDGE ? 1 : 0;
  useEffect(() => {
    if (!active) return;
    const onScroll = () => setDrag((d) => d && { ...d, scrollY: window.scrollY });
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, [active]);
  useEffect(() => {
    if (!edge) return;
    const timer = setInterval(() => window.scrollBy(0, edge * 10), 16);
    return () => clearInterval(timer);
  }, [edge]);

  function start(index: number, e: ReactPointerEvent<HTMLElement>) {
    if (e.button !== 0) return;
    const list = e.currentTarget.closest("ul");
    if (!list) return;
    // Offene Eingabe zuerst speichern: danach kann sich die Höhe der Zeilen ändern.
    (document.activeElement as HTMLElement | null)?.blur?.();
    const scrollY = window.scrollY;
    const rows = [...list.children].map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + scrollY, bottom: r.bottom + scrollY };
    });
    if (rows.length !== items.length) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      index,
      startY: e.clientY + scrollY,
      clientY: e.clientY,
      scrollY,
      rows,
      gap: rows.length > 1 ? rows[1].top - rows[0].bottom : 0,
    });
  }

  function end() {
    if (!drag) return;
    const from = drag.index;
    setDrag(null);
    if (target !== from) onMove(from, target);
  }

  function onKeyDown(index: number, e: KeyboardEvent<HTMLElement>) {
    const to = e.key === "ArrowUp" ? index - 1 : e.key === "ArrowDown" ? index + 1 : -1;
    if (to < 0 || to >= items.length) return;
    e.preventDefault();
    onMove(index, to);
  }

  return (
    <ul className={className}>
      {items.map((item, i) => {
        const dragging = drag?.index === i;
        let shift = 0;
        if (drag && !dragging) {
          const own = drag.rows[drag.index];
          const step = own.bottom - own.top + drag.gap;
          if (drag.index < i && i <= target) shift = -step;
          if (target <= i && i < drag.index) shift = step;
        }
        return renderRow(item, i, {
          dragging,
          style: {
            transform: dragging ? `translateY(${dy}px)` : shift ? `translateY(${shift}px)` : undefined,
            transition: drag && !dragging ? "transform 150ms ease" : "none",
            position: "relative",
            zIndex: dragging ? 10 : undefined,
          },
          handle: {
            onPointerDown: (e) => start(i, e),
            onPointerMove: (e) => {
              const { clientY } = e;
              setDrag((d) => d && { ...d, clientY });
            },
            onPointerUp: end,
            onPointerCancel: () => setDrag(null),
            onKeyDown: (e) => onKeyDown(i, e),
          },
        });
      })}
    </ul>
  );
}
