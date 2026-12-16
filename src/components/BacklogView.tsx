"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { addTask, backlogTasks } from "@/lib/repo";
import TaskRow from "./TaskRow";

/** Aufgaben ohne Tag. Von hier lassen sie sich auf heute legen. */
export default function BacklogView() {
  const tasks = useLiveQuery(() => backlogTasks(), []);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    await addTask(title, null);
    setTitle("");
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
        Backlog {tasks ? `(${tasks.length})` : ""}
      </h2>
      <form onSubmit={submit}>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Aufgabe ins Backlog …"
          aria-label="Neue Aufgabe im Backlog"
          className="w-full rounded-xl border border-dashed border-black/20 bg-transparent px-4 py-3 placeholder:text-neutral-400 focus:border-solid focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:border-white/20"
        />
      </form>
      {message && <p className="text-sm text-orange-700 dark:text-orange-400">{message}</p>}
      <ul className="flex flex-col gap-2">
        {tasks?.map((task) => (
          <TaskRow key={task.id} task={task} day={null} onMessage={setMessage} />
        ))}
      </ul>
      {tasks?.length === 0 && <p className="text-sm text-neutral-400">Das Backlog ist leer.</p>}
    </section>
  );
}
