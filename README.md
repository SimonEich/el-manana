# El Mañana

Drei Aufgaben pro Tag, Notizen dazu – auf allen Geräten, auch offline. Details: [SPEC.md](SPEC.md).

**Stand: Phase 1–3** – Login mit E-Mail + Passwort, Tagesansicht (3 Aufgaben, Notizen mit Thema, Bilder per Cmd+V), Backlog,
Wochenansicht (KW) mit offenen Aufgaben der Vorwoche, Notizen nach Themen mit Suche,
lokale Datenbank mit Sync zu Supabase, installierbar als App (PWA) und startet auch offline,
KI-Steuerung über einen Claude-Connector (MCP). KI-Chat in der App (Phase 5) folgt.

Live: https://el-manana.vercel.app

## Als App installieren
- **iPhone (Safari):** Teilen-Symbol → „Zum Home-Bildschirm“
- **Android (Chrome):** Menü ⋮ → „App installieren“
- **Mac/PC (Chrome/Edge):** Installieren-Symbol rechts in der Adresszeile

Einmal mit Internet öffnen und anmelden – danach startet die App auch offline.
Änderungen werden synchronisiert, sobald wieder Internet da ist.

## Einrichtung

### 1. Supabase
1. Projekt anlegen (Region **Frankfurt / eu-central-1**).
2. **SQL Editor** → Inhalt von [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) ausführen.
3. **Authentication → URL Configuration**
   - Site URL: `http://localhost:3000` (später die Vercel-URL)
   - Redirect URLs: `http://localhost:3000/auth/callback` (später zusätzlich `https://<deine-app>.vercel.app/auth/callback`)
4. Login läuft per **E-Mail + Passwort**. Damit beim Registrieren keine Bestätigungsmail nötig ist:
   **Authentication → Sign In / Providers → Email** → „Confirm email“ ausschalten.

### 2. Lokale Umgebung
```bash
cp .env.example .env.local   # URL und Publishable Key aus Supabase eintragen
npm install
npm run dev
```
Dann http://localhost:3000 öffnen.

## Claude verbinden (KI)
1. In Supabase `supabase/migrations/0002_ai.sql` im SQL Editor ausführen.
2. Secret Key aus Supabase (**Project Settings → API Keys → Secret key**, `sb_secret_…`) als
   `SUPABASE_SECRET_KEY` in `.env.local` **und** bei Vercel (Production) eintragen. Niemals mit `NEXT_PUBLIC_`!
3. In der App oben rechts auf **KI** → „Neue Connector-URL erzeugen“ → URL kopieren.
4. In claude.ai: **Einstellungen → Connectors → Custom Connector hinzufügen**, Name „El Mañana“, URL einfügen.
5. Im Chat den Connector einschalten und z. B. fragen: „Verteil meine offenen Aufgaben auf die nächsten Tage.“

Werkzeuge: Überblick, Woche, Aufgaben auflisten, freie Plätze, anlegen/ändern/verschieben/löschen,
Notizen durchsuchen/anlegen, letzte KI-Änderung rückgängig machen (`src/lib/mcp/`).

## Training
1. In Supabase `supabase/migrations/0003_training.sql` im SQL Editor ausführen.
2. Auf der Tagesseite rechts neben „3 Main Tasks“ auf den Training-Button tippen, Art wählen (Joggen, Rücken, Brust …).
3. In der Detailansicht Übungen abhaken: „Gemacht?“ setzen, Wiederholungen/Minuten und Gewicht (kg) freiwillig eintragen.
   Der Button zeigt das Emoji der Art und wird grün, wenn das Training erledigt ist.

Abhaken geht nur bis heute; für kommende Tage lässt sich ein Training nur planen.

**Eigene Trainings:** In der Auswahl „+ Neues Training“ (Name, Emoji, Übungen). Es bleibt unter „Eigene Trainings“ gespeichert;
✏️ bearbeitet oder löscht es. Umbenennen gilt auch für vergangene Tage. Geänderte Übungen gelten für offene Tage ab heute und den Wochenplan,
sofern sie dort nicht einzeln angepasst wurden. Löschen entfernt es nur aus der Auswahl. Gespeichert in `user_settings` (`custom_trainings`), keine Migration nötig.

## Meditation
1. In Supabase `supabase/migrations/0004_meditation.sql` im SQL Editor ausführen.
2. Auf der Tagesseite auf 🪷 tippen: Minuten wählen, Start. Am Ende ertönt ein Gong und der Tag wird als meditiert abgehakt.
   Mit einer anderen App meditiert? Einfach den Haken setzen.

Die Wochenansicht zeigt pro Tag Training (geplant / trainiert / ausgelassen) und Meditation.
Im Reiter **Kalender** schaltest du oben zwischen **Woche / Monat / Jahr** um (Monatskalender, Jahresübersicht).
Übungen lassen sich am Griff ⋮⋮ per Drag & Drop umsortieren.

Über den Connector: `list_trainings`, `set_training`, `delete_training`, `list_meditations`, `set_meditation` (z. B. „Trag mir Mo/Mi/Fr Rücken, Brust, Beine ein“).

## Aufbau
- `src/lib/db.ts` – lokale Datenbank (IndexedDB über Dexie); die UI liest und schreibt nur hier
- `src/lib/sync.ts` – Abgleich mit Supabase (Push der geänderten Zeilen, Pull per Zeitstempel, Realtime)
- `src/lib/repo.ts` – Aktionen: Aufgaben, Notizen, Themen, Bilder (inkl. 3-Aufgaben-Regel)
- `src/proxy.ts` – Session-Erneuerung und Weiterleitung zu `/login`
- `public/sw.js` – Service Worker: App-Dateien für den Offline-Start (nur im Production-Build aktiv)
- `src/app/manifest.ts` – Web-App-Manifest (Name, Icons, Vollbild)
- `src/app/api/mcp/[token]/route.ts` – MCP-Endpunkt für Claude (Schlüssel in der URL)
- `src/lib/mcp/` – KI-Werkzeuge und Datenzugriff inkl. Änderungsprotokoll
- `src/lib/training.ts` – Trainingsarten mit Emoji und Standard-Übungen
- `src/components/` – Oberfläche (Tag, Backlog, Aufgaben, Notizen)
# El-Ma-ana

## Länder

Einmalig `supabase/migrations/0005_locations.sql` im Supabase-SQL-Editor ausführen.

- Tagesseite: unter dem Datum auf **🌍 Land?** tippen und ein Land wählen.
- Längere Aufenthalte: im Monatskalender über die Tage ziehen (am Handy kurz halten, dann ziehen) oder im Reiter Kalender auf **🌍** tippen. Der Zeitraum ist mit der angezeigten Woche oder dem Monat vorbelegt und frei änderbar (max. 400 Tage).
- Flaggen erscheinen in Woche, Monat und Jahr. Die Jahresansicht zeigt einen Balken über das ganze Jahr: Tage pro Land, nicht eingetragene Tage bleiben leer.
- Connector: `list_locations`, `set_location`.

## Tagesabschluss, Wochenplan, Kalender, Notiz-Archiv

Einmalig `supabase/migrations/0006_settings_archive_plan.sql` im Supabase-SQL-Editor ausführen.

- **Tagesabschluss:** Ab 16 Uhr (und an vergangenen Tagen) erscheint bei offenen Aufgaben „🌙 Tag abschliessen“:
  pro Aufgabe Erledigt / → Morgen / Nächster freier Tag / Backlog. Ist der Zieltag voll, kommt die Aufgabe auf den nächsten freien Werktag.
  Heute zeigt „⏰ offene Aufgaben von früheren Tagen“ alles, was liegen geblieben ist.
- **Wiederkehrende Trainings:** Auf der Trainingsseite „🔁 Jeden Montag wiederholen“. Die App trägt das Training für die nächsten 12 Wochen ein.
  Selbst geänderte oder entfernte Tage bleiben, wie sie sind. Übersicht und Entfernen unter „Wochenplan“.
- **Kalender einblenden:** Tagesseite → „📅 Termine aus Outlook oder Google einblenden“ → geheimen ICS-Link einfügen.
  Termine erscheinen auf der Tagesseite und in der Woche (nur lesend). Der Link wird nur serverseitig abgerufen (`/api/calendar`).
- **Notizen archivieren:** Notizen werden nicht mehr gelöscht, sondern archiviert (Notizen → 🗄️ Archiv → Wiederherstellen).
  Nur komplett leere Notizen verschwinden ganz.
- **Notizen bearbeiten und verschieben:** In der Notizansicht „✏️ Bearbeiten“ (oder Doppelklick auf den Text) öffnet die Notiz zum Bearbeiten.
  Über das 📅-Datum neben dem Thema hängst du eine Notiz an einen anderen Tag (auch in der Tagesansicht).
  Der Connector kann Notizen mit `update_note` ändern, ergänzen, verschieben und archivieren.
- Connector: `get_training_plan`, `set_training_plan`; `get_week` enthält Termine; `search_notes` mit `archived: true` sucht im Archiv.

## Projekte, Meilensteine, eigenes Trainings-Emoji

Einmalig `supabase/migrations/0007_projects.sql` im Supabase-SQL-Editor ausführen.

- **📁 Projekte** (eigener Reiter): Projekt mit Emoji anlegen. Darin gibt es 🏁 Meilensteine und 📅 Termine mit Datum (Termine optional mit Uhrzeit), Aufgaben mit Fortschrittsbalken und Notizen.
  Aufgaben ordnest du über ⋯ → „📁 Projekt …“ zu, Notizen über die Projektauswahl neben dem Thema. Danach zeigt die Aufgabe das Projekt-Emoji.
  Aufgaben können auch an einem 🏁 Meilenstein hängen: im selben Menü unter dem Projekt oder im Projekt selbst („+ Aufgabe“ beim Meilenstein bzw. „🏁 zuordnen“). Migration: `0010_task_milestones.sql`.
  Im Projekt bearbeitest du Aufgaben und Notizen wie in der Tagesansicht (Titel, Größe, Tag, Deadline, Links, Projekt, Meilenstein).
  Auch Notizen können an einem Meilenstein hängen (Migration `0011_note_milestones.sql`). Mit den Filter-Knöpfen im Projekt zeigst du nur Aufgaben und Notizen eines Meilensteins. Zusätzlich filterst du nach Thema, auch kombiniert.
  Aufgaben haben dieselben Themen wie Notizen: über „🏷️ Thema“ im Projekt oder ⋯ → „🏷️ Thema …“ am Tag (Migration `0012_task_topics.sql`).
  Aufgaben und Notizen verschiebst du im Projekt am Griff ⋮⋮; die Reihenfolge am Tag bleibt davon unberührt.
  Meilensteine und Termine bearbeitest du über ✏️ (Name, Datum, bei Terminen die Uhrzeit).
- Meilensteine und Projekttermine erscheinen unter „Termine“ auf der Tagesseite, in der Woche und im Monat (🏁 / 📌).
- **Trainings-Emoji:** Auf der Trainingsseite auf das Emoji tippen, um ein Emoji vorzuschlagen oder ein eigenes einzugeben. Es gilt für diese Trainingsart künftig und im Wochenplan.
- **Handy:** Die Reiter oben zeigen nur Emojis (☀️ 📅 📁 📝 📥).
- Connector: `list_projects`, `get_project`, `create_project`, `update_project`, `add_project_item`, `update_project_item`, `assign_project`. `create_task` und `add_note` nehmen `project_id`.

## Deadlines für Aufgaben

Einmalig `supabase/migrations/0008_task_deadline.sql` im Supabase-SQL-Editor ausführen.

- Über ⋯ → „⏰ Deadline …“ ein Datum wählen. Unter dem Titel erscheint dann ⏰ mit Datum und Restzeit: grau, ab 2 Tagen vorher orange, überfällig rot.
- Ein Klick auf die Anzeige ändert die Deadline, ⋯ → „Deadline entfernen“ löscht sie.
- Connector: `create_task` und `update_task` nehmen `deadline` (bei `update_task` entfernt `null` sie).

## Links an Aufgaben und Notizen

Einmalig `supabase/migrations/0009_links.sql` im Supabase-SQL-Editor ausführen.

- **Aufgaben:** Adresse einfach mit in den Titel einfügen – sie wird abgetrennt und als Button angezeigt. Oder ⋯ → „🔗 Link …“ mit eigenem Namen.
- **Notizen:** Eine Adresse einfügen oder „🔗 Link“ antippen. Adressen mitten im Text bleiben stehen und erscheinen zusätzlich als Button.
- Bekannte Dienste (Google Sheets, Docs, Drive, GitHub …) bekommen automatisch Name und Emoji; umbenennen und entfernen im selben Menü.
- Connector: `create_task`, `update_task`, `add_note`, `update_note` nehmen `links` (`url`, `label`).

## Bewegungs-Timer

Oben auf ⏱️ tippen, Minuten wählen, Start. Nach Ablauf kommt eine stille Benachrichtigung (kein Ton) und ein Hinweis in der App:
„Bewegt, weiter“ startet neu, „In 5 Min.“ erinnert noch einmal. Der Timer gilt nur auf dem jeweiligen Gerät.
Die App muss dafür offen sein (Hintergrund genügt), und Benachrichtigungen müssen im Browser und im Betriebssystem erlaubt sein.

## Wetter

In der Tagesansicht steht unter dem Datum das Wetter am aktuellen Standort für Nacht (3 Uhr) 🌃, Morgen (8) 🌅, Mittag (13) 🕛, Abend (18) 🌇 und Nacht (23) 🌃, jeweils mit Wetter-Emoji und Temperatur. Beim Blättern zeigt jeder Tag seine Vorhersage, soweit Open-Meteo Daten hat (bis 16 Tage voraus, 3 Tage zurück).
Beim ersten Mal auf „🌦️ Wetter anzeigen“ tippen und den Standort erlauben. Die Daten kommen von [Open-Meteo](https://open-meteo.com) (kostenlos, ohne Schlüssel).
Der Standort wird auf etwa 1 km gerundet, nur vom Browser an Open-Meteo geschickt und nur lokal auf dem Gerät gemerkt (nicht auf dem Server). Die Vorhersage wird 30 Minuten zwischengespeichert. Antippen aktualisiert sie.

## Wellen (Surf-Forecast)

Ist das Meer höchstens 100 km entfernt, zeigt der Kalender für die nächsten 7 Tage die maximale Wellenhöhe am nächsten Meerpunkt.
In der Woche steht z. B. `🌊 1.2 m · ↔ 225 m`. Die zweite Zahl ist der Abstand zwischen den Wellen, berechnet aus der Periode mit L ≈ 1,56 · T². Im Monat steht `🌊1.2`.
Wenn du darüberfährst oder den Finger darauf hältst, siehst du die Periode in Sekunden und die Entfernung zum Meerpunkt. Weiter weg vom Meer erscheint nichts.
In der Tagesansicht erscheinen die Wellen zusätzlich unter dem Wetter (Höhe, Abstand, Periode, Entfernung zum Meer), soweit der Forecast reicht (meist rund 9 Tage).
Die Daten kommen von der Open-Meteo Marine API (kostenlos). Es wird nur abgefragt, wenn der Standort fürs Wetter schon erlaubt ist.
Die Ergebnisse werden zwischengespeichert: am Meer 3 Stunden, im Landesinneren 24 Stunden.

