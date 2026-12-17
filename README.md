# El Mañana

Drei Aufgaben pro Tag, Notizen dazu – auf allen Geräten, auch offline. Details: [SPEC.md](SPEC.md).

**Stand: Phase 1–3** – Login mit E-Mail + Passwort, Tagesansicht (3 Aufgaben, Notizen mit Thema, Bilder per Cmd+V), Backlog,
Wochenansicht (KW) mit offenen Aufgaben der Vorwoche, Notizen nach Themen mit Suche,
lokale Datenbank mit Sync zu Supabase, installierbar als App (PWA) und startet auch offline,
KI-Chat direkt in der App (mit Spracheingabe) und KI-Steuerung über einen Claude-Connector (MCP).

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
3. In der App oben rechts auf **KI** → „Mit Claude.ai verbinden“ → „Neue Connector-URL erzeugen“ → URL kopieren.
4. In claude.ai: **Einstellungen → Connectors → Custom Connector hinzufügen**, Name „El Mañana“, URL einfügen.
5. Im Chat den Connector einschalten und z. B. fragen: „Verteil meine offenen Aufgaben auf die nächsten Tage.“

Werkzeuge: Überblick, Woche, Aufgaben auflisten, freie Plätze, anlegen/ändern/verschieben/löschen,
Notizen durchsuchen/anlegen, letzte KI-Änderung rückgängig machen (`src/lib/mcp/`).

## KI-Chat in der App
1. Schritte 1–2 oben (Tabellen und `SUPABASE_SECRET_KEY`) müssen erledigt sein.
2. In der Claude Console (https://platform.claude.com) einen API-Schlüssel erstellen. Die Nutzung wird dort
   separat abgerechnet, nicht über ein claude.ai-Abo.
3. Als `ANTHROPIC_API_KEY` in `.env.local` **und** bei Vercel eintragen (nie mit `NEXT_PUBLIC_`).
4. In der App oben rechts auf **KI** tippen. Das Mikrofon-Symbol diktiert (Chrome, Safari, Edge).

Optional: `ANTHROPIC_MODEL` (Standard `claude-opus-5-5`). Der Chat nutzt dieselben Werkzeuge wie der Connector
(`src/lib/mcp/tools.ts`); Änderungen lassen sich mit „mach das rückgängig“ zurücknehmen.

## Aufbau
- `src/lib/db.ts` – lokale Datenbank (IndexedDB über Dexie); die UI liest und schreibt nur hier
- `src/lib/sync.ts` – Abgleich mit Supabase (Push der geänderten Zeilen, Pull per Zeitstempel, Realtime)
- `src/lib/repo.ts` – Aktionen: Aufgaben, Notizen, Themen, Bilder (inkl. 3-Aufgaben-Regel)
- `src/proxy.ts` – Session-Erneuerung und Weiterleitung zu `/login`
- `public/sw.js` – Service Worker: App-Dateien für den Offline-Start (nur im Production-Build aktiv)
- `src/app/manifest.ts` – Web-App-Manifest (Name, Icons, Vollbild)
- `src/app/api/mcp/[token]/route.ts` – MCP-Endpunkt für Claude (Schlüssel in der URL)
- `src/app/api/chat/route.ts` – KI-Chat (Claude API mit Werkzeugen, Antwort gestreamt)
- `src/lib/mcp/` – KI-Werkzeuge (`tools.ts`) und Datenzugriff inkl. Änderungsprotokoll
- `src/components/` – Oberfläche (Tag, Backlog, Aufgaben, Notizen)
# El-Ma-ana
