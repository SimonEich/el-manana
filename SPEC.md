# El Mañana – Spezifikation

> Stand: 16.12.2026

Eine Web-App für die tägliche Planung: **maximal 3 Aufgaben pro Tag** plus freie Notizen. Sie läuft auf allen Geräten, auch offline, und lässt sich per KI steuern. Vorbild ist der bisherige Obsidian-Ablauf (Tagesnotizen, KW-Übersicht, offene Aufgaben weitertragen).

---

## 1. Funktionen

### 1.1 Konto
- Jeder kann sich registrieren und hat ein eigenes Konto. Am Anfang gibt es nur einen Nutzer.
- Login mit **E-Mail und selbst gewähltem Passwort** (keine Mails nötig). Passwort lässt sich in der App ändern.
- Jeder Nutzer sieht ausschließlich seine eigenen Daten (Row Level Security).

### 1.2 Tagesansicht („Heute“)
- Oben stehen **3 Aufgaben-Slots**. Mehr als 3 Aufgaben pro Tag sind nicht möglich.
- Aufgaben haben einen Titel, einen Status (offen/erledigt) und eine **Größe S/M/L**. Die Größe setzt der Nutzer selbst oder die KI schätzt sie.
- Darunter stehen **Notizen**, die mit `+` hinzugefügt werden. Jede Notiz hat ein optionales **Thema** (z. B. „Brenner“, „Odoo“) und Markdown-Text.
- **Bilder** lassen sich mit `Cmd+V` direkt in eine Notiz einfügen.
- Zwischen den Tagen wechselt man mit Pfeilen oder Wischen und einer Datumsauswahl.

### 1.3 Backlog
- Aufgaben ohne Tag landen im Backlog, z. B. eine 4. Aufgabe oder Liegengebliebenes.
- Aufgaben lassen sich zwischen Backlog und Tagen verschieben, per Drag & Drop oder über das Menü.

### 1.4 Wochenansicht (KW)
- Die Tage Mo–So der Woche stehen nebeneinander, jeweils mit ihren 3 Aufgaben.
- Pro Woche: erledigt / offen, **offene Aufgaben aus der Vorwoche** und eine **Zusammenfassung der Woche** (KI).

### 1.5 Notizen-Reiter
- Ein eigener Reiter zeigt alle Notizen **nach Themen gruppiert**, innerhalb eines Themas chronologisch.
- Notizen gehören trotzdem immer zu einem Tag. Das Thema ist nur eine zusätzliche Sortierung.
- Volltextsuche über alle Notizen.

### 1.6 Wochenenden
- **Wochenenden** werden in Tages- und Wochenansicht farbig markiert. Feiertage und Urlaub gibt es nicht.
- Auch am Wochenende lassen sich Aufgaben eintragen. Die KI plant dort aber standardmäßig nichts ein.

### 1.7 KI-Steuerung
Die KI darf **direkt ändern**:
- offene Aufgaben auf die nächsten Tage **verteilen**, unter Beachtung der Größe, der freien Slots und der Wochenenden
- freie Slots **auffüllen** („gib mir noch 2 kleine Aufgaben“)
- Aufgaben **zusammenfassen, umformulieren, aufteilen und schätzen**
- **Fragen zu Notizen beantworten** („was haben wir zu Befundung 2 entschieden?“)
- **Wochenzusammenfassung** schreiben

Jede Änderung der KI wird protokolliert und lässt sich **rückgängig machen**.

### 1.8 Spracheingabe
- Phase 1: **Wispr Flow** systemweit (Mac und iOS-Tastatur). Dafür ist keine Anbindung in der App nötig.
- Später optional ein Mikrofon-Button mit einer Whisper-API.

### 1.9 Offline und PWA
- Die App ist als **PWA** auf Handy und Laptop installierbar.
- **Alles funktioniert offline**: lesen, Aufgaben anlegen und abhaken, Notizen schreiben, Bilder einfügen.
- Sobald wieder Internet da ist, wird synchronisiert und alle Geräte werden aktualisiert.
- Die KI-Funktionen brauchen Internet.

---

## 2. Technik

| Bereich | Wahl |
|---|---|
| Framework | Next.js (App Router), TypeScript |
| UI | Tailwind CSS, shadcn/ui |
| Hosting | Vercel |
| Datenbank, Auth, Bilder | Supabase (Postgres, Auth, Storage), Region Frankfurt |
| Lokale Daten (offline) | IndexedDB über **Dexie** |
| Sync | eigene Sync-Schicht (siehe 2.1); Ausweichlösung: PowerSync |
| PWA / Service Worker | Serwist |
| KI | Claude: MCP-Connector (über das Team-Abo), später Anthropic-API für den In-App-Chat |

### 2.1 Offline-Sync (Local-first)
- Die UI liest und schreibt **immer lokal** (Dexie). Das ist von Anfang an so gebaut, nicht nachträglich ergänzt.
- IDs sind UUIDs, die auf dem Client erzeugt werden. Jede Zeile hat `updated_at` und `deleted_at` (Soft Delete).
- Lokale Änderungen kommen in eine **Outbox** und werden beim Online-Gehen an Supabase geschickt. Danach werden alle Änderungen seit dem letzten Sync geholt.
- Bei Konflikten gewinnt die **neuere Änderung** (Last-Write-Wins pro Zeile). Für einen einzelnen Nutzer reicht das.
- **3-Aufgaben-Regel bei Konflikten:** Haben zwei Geräte offline denselben Tag gefüllt, kommt die jüngste überzählige Aufgabe ins Backlog und es erscheint ein Hinweis.
- Bilder werden offline lokal gespeichert und beim Sync hochgeladen.
- Live-Aktualisierung auf anderen Geräten über Supabase Realtime.

### 2.2 KI-Anbindung
1. **MCP-Server** als Route in der Next.js-App mit Tools wie `get_day`, `get_week`, `list_open_tasks`, `create_task`, `update_task`, `move_task`, `search_notes`, `undo_last_change`.
   Er wird in claude.ai als **Custom Connector** eingebunden. Die Nutzung läuft über das Team-Abo, ohne API-Kosten.
2. **In-App-Chat und Wochenzusammenfassung** über die Anthropic-API mit den gleichen Tools. Für Schätzen und Verteilen reicht ein kleines Modell (Haiku), für Zusammenfassungen ein größeres (Sonnet). Die API wird separat abgerechnet.

---

## 3. Datenmodell

```
topics        id, user_id, name, color, updated_at, deleted_at
tasks         id, user_id, title, status (open|done), size (S|M|L|null),
              size_source (user|ai), day (date|null = Backlog), slot (1-3|null),
              origin_day, position, updated_at, deleted_at
notes         id, user_id, day, topic_id (null), content (markdown),
              position, updated_at, deleted_at
note_images   id, user_id, note_id, storage_path, updated_at, deleted_at
user_settings user_id, week_start
change_log    id, user_id, actor (user|ai), entity, entity_id, before, after, created_at
```

- Max. 3 Aufgaben pro Tag: eindeutiger Index auf `(user_id, day, slot)`, wenn `day` gesetzt ist und die Zeile nicht gelöscht ist.
- RLS: Jede Tabelle erlaubt nur `user_id = auth.uid()`.

---

## 4. Phasen

1. **Grundgerüst:** Next.js, Supabase Auth (E-Mail + Passwort), Schema + RLS, Dexie mit Sync (online), Tagesansicht mit 3 Aufgaben, Notizen mit Thema, Bilder per Cmd+V, Backlog.
2. **Offline + PWA:** Service Worker, Outbox, Konfliktregeln, installierbar.
3. **Ansichten:** Wochenansicht (KW), Notizen-Reiter nach Themen, Suche, Wochenenden markieren.
4. **KI über MCP:** Connector für claude.ai, Tools, Änderungsprotokoll + Undo, Größenschätzung.
5. **KI in der App:** Chat, Wochenzusammenfassung, optional Mikrofon-Button.

---

## 5. Entscheidungen
- Name: **El Mañana**
- Keine Feiertage, kein Urlaub – nur Wochenenden werden markiert
- GitHub-Repo: öffentlich
