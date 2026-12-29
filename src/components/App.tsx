"use client";

import { use, useEffect, useState } from "react";
import { browser } from "react-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { applyTrainingPlan, getTrainingPlan, setCurrentUser } from "@/lib/repo";
import { getSupabase } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { clearLocalData, onSyncStatus, startSync, type SyncStatus } from "@/lib/sync";
import { today } from "@/lib/dates";
import BacklogView from "./BacklogView";
import DayView from "./DayView";
import ConnectDialog from "./ConnectDialog";
import MoveTimer from "./MoveTimer";
import NotesView from "./NotesView";
import MeditationPage from "./MeditationPage";
import TrainingPage from "./TrainingPage";
import PasswordDialog from "./PasswordDialog";
import OverviewView from "./OverviewView";
import ProjectsView from "./ProjectsView";

type Tab = "day" | "week" | "projects" | "notes" | "backlog";

const TABS: { key: Tab; label: string; emoji: string }[] = [
  { key: "day", label: "Tag", emoji: "☀️" },
  { key: "week", label: "Kalender", emoji: "📅" },
  { key: "projects", label: "Projekte", emoji: "📁" },
  { key: "notes", label: "Notizen", emoji: "📝" },
  { key: "backlog", label: "Backlog", emoji: "📥" },
];

export default function App() {
  use(browser("Die App liest lokale Daten aus IndexedDB."));

  // Mit dem zuletzt angemeldeten Nutzer sofort starten: die Daten liegen auf dem Gerät. Die Anmeldung
  // wird im Hintergrund geprüft; ohne Netz kann das Erneuern des Tokens bis zu 30 s dauern.
  const [userId, setUserId] = useState<string | null | undefined>(startUser);
  const [tab, setTab] = useState<Tab>("day");
  const [day, setDay] = useState(today);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [subPage, setSubPage] = useState<{ kind: "training" | "meditation"; day: string } | null>(null);

  // Training/Meditation als eigene „Seite“: die Zurück-Taste von Browser/Handy schließt sie.
  useEffect(() => {
    const onPop = () => setSubPage(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Anmeldestatus (funktioniert auch offline: die Session liegt lokal).
  useEffect(() => {
    if (!supabaseConfigured) return;
    const supabase = getSupabase();
    // setCurrentUser vor dem Rendern der Kinder setzen: deren Abfragen brauchen die Nutzer-ID.
    const apply = (id: string | null) => {
      setCurrentUser(id);
      setUserId(id);
      writeLastUser(id);
    };
    // Ohne (funktionierendes) Netz kann das Login-Token nicht erneuert werden. Dann mit dem zuletzt angemeldeten
    // Nutzer lokal weiterarbeiten; der Sync holt die Anmeldung nach, sobald Internet da ist.
    const applyOrKeepOffline = (id: string | null, failed: boolean) => {
      const last = readLastUser();
      if (!id && last && (failed || !navigator.onLine)) {
        setCurrentUser(last);
        setUserId(last);
      } else {
        apply(id);
      }
    };
    supabase.auth
      .getSession()
      .then(({ data, error }) => applyOrKeepOffline(data.session?.user.id ?? null, Boolean(error)))
      .catch(() => applyOrKeepOffline(null, true));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Die erste Meldung ist auch bei einem Netzfehler leer; dafür ist getSession oben zuständig.
      if (event === "INITIAL_SESSION") return;
      if (event === "SIGNED_OUT") apply(null);
      else applyOrKeepOffline(session?.user.id ?? null, false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Sync starten, sobald jemand angemeldet ist.
  useEffect(() => {
    if (!userId) return;
    return startSync(userId);
  }, [userId]);

  useEffect(() => {
    if (userId === null) window.location.replace("/login");
  }, [userId]);

  if (!supabaseConfigured) {
    return (
      <main className="mx-auto max-w-md p-6 text-sm">
        Supabase ist noch nicht eingerichtet. Kopiere <code>.env.example</code> nach <code>.env.local</code>{" "}
        und trage URL und Publishable Key ein.
      </main>
    );
  }
  if (!userId) return <div className="flex-1" />;

  function openSubPage(kind: "training" | "meditation", d: string) {
    window.history.pushState({ subPage: kind }, "");
    setSubPage({ kind, day: d });
    window.scrollTo(0, 0);
  }

  function closeSubPage() {
    if (window.history.state?.subPage) window.history.back();
    else setSubPage(null);
  }

  function openDay(d: string) {
    setDay(d);
    setTab("day");
  }

  async function signOut() {
    writeLastUser(null);
    await getSupabase().auth.signOut().catch(() => undefined);
    await clearLocalData();
    window.location.replace("/login");
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 pb-16">
      <PlanApplier />
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-4">
        <h1 className="text-xl font-semibold tracking-tight">El Mañana</h1>
        <div className="flex items-center gap-3">
          <SyncBadge />
          <MoveTimer />
          <button
            type="button"
            onClick={() => setConnectOpen(true)}
            className="text-sm font-medium text-orange-700 hover:text-orange-900 dark:text-orange-400 dark:hover:text-orange-300"
          >
            KI
          </button>
          <button
            type="button"
            onClick={() => setPasswordOpen(true)}
            className="text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
          >
            Passwort
          </button>
          <button
            type="button"
            onClick={signOut}
            className="text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
          >
            Abmelden
          </button>
        </div>
      </header>

      {subPage?.kind === "training" ? (
        <TrainingPage day={subPage.day} onBack={closeSubPage} />
      ) : subPage?.kind === "meditation" ? (
        <MeditationPage day={subPage.day} onBack={closeSubPage} />
      ) : (
        <>
          <nav className="mb-6 flex gap-1 rounded-xl bg-neutral-200/60 p-1 text-sm dark:bg-neutral-800/60">
            {TABS.map((t) => (
              <TabButton key={t.key} active={tab === t.key} onClick={() => setTab(t.key)} label={t.label}>
                {/* Handy: nur Emoji, ab Tablet-Breite: Text */}
                <span aria-hidden className="emoji text-lg leading-none sm:hidden">
                  {t.emoji}
                </span>
                <span className="hidden sm:inline">{t.label}</span>
              </TabButton>
            ))}
          </nav>
    
          {tab === "day" && (
            <DayView
              day={day}
              onDayChange={setDay}
              onOpenTraining={() => openSubPage("training", day)}
              onOpenMeditation={() => openSubPage("meditation", day)}
            />
          )}
          {tab === "week" && <OverviewView day={day} onDayChange={setDay} onOpenDay={openDay} />}
          {tab === "projects" && <ProjectsView onOpenDay={openDay} />}
          {tab === "notes" && <NotesView onOpenDay={openDay} />}
          {tab === "backlog" && <BacklogView />}
        </>
      )}
      {passwordOpen && <PasswordDialog onClose={() => setPasswordOpen(false)} />}
      {connectOpen && <ConnectDialog onClose={() => setConnectOpen(false)} />}
    </div>
  );
}

function TabButton({
  active,
  disabled,
  onClick,
  label,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      title={label}
      className={`flex-1 rounded-lg px-3 py-1.5 font-medium transition ${
        active
          ? "bg-white shadow-sm dark:bg-neutral-900"
          : "text-neutral-600 hover:text-neutral-900 disabled:opacity-40 dark:text-neutral-400 dark:hover:text-neutral-100"
      }`}
    >
      {children}
    </button>
  );
}

const STATUS_LABEL: Record<SyncStatus, string> = {
  idle: "Synchron",
  syncing: "Synchronisiere …",
  offline: "Offline",
  error: "Sync-Fehler",
};

const STATUS_DOT: Record<SyncStatus, string> = {
  idle: "bg-emerald-500",
  syncing: "bg-sky-500 animate-pulse",
  offline: "bg-neutral-400",
  error: "bg-red-500",
};

function SyncBadge() {
  const [status, setStatus] = useState<SyncStatus>("idle");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(
    () =>
      onSyncStatus((s, n) => {
        setStatus(s);
        if (n) setNotice(n);
      }),
    [],
  );

  return (
    <>
      <span className="flex items-center gap-1.5 text-xs text-neutral-500">
        <span className={`h-2 w-2 rounded-full ${STATUS_DOT[status]}`} />
        {STATUS_LABEL[status]}
      </span>
      {notice && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-4 z-10 mx-auto flex max-w-md items-start gap-3 rounded-xl bg-neutral-900 p-4 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900"
        >
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-medium opacity-70 hover:opacity-100">
            OK
          </button>
        </div>
      )}
    </>
  );
}

const LAST_USER_KEY = "el-manana:last-user";

function readLastUser(): string | null {
  try {
    return localStorage.getItem(LAST_USER_KEY);
  } catch {
    return null;
  }
}

/** Startwert beim Öffnen; setzt den Nutzer gleich auch für die Abfragen der Kinder. */
function startUser(): string | undefined {
  const last = supabaseConfigured ? readLastUser() : null;
  if (!last) return undefined;
  setCurrentUser(last);
  return last;
}

function writeLastUser(id: string | null) {
  try {
    if (id) localStorage.setItem(LAST_USER_KEY, id);
    else localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // privater Modus o. Ä. – dann gibt es eben keinen Offline-Fallback
  }
}

/** Trägt wiederkehrende Trainings aus dem Wochenplan ein (beim Start und bei jeder Planänderung). */
function PlanApplier() {
  const plan = useLiveQuery(async () => JSON.stringify(await getTrainingPlan()), []);
  useEffect(() => {
    if (plan) void applyTrainingPlan();
  }, [plan]);
  return null;
}
