# El Mañana

Drei Aufgaben pro Tag, Notizen dazu – auf allen Geräten, auch offline. Details: [SPEC.md](SPEC.md).

**Stand: Phase 1 + 3** – Login per E-Mail-Link, Tagesansicht (3 Aufgaben, Notizen mit Thema, Bilder per Cmd+V), Backlog,
Wochenansicht (KW) mit offenen Aufgaben der Vorwoche, Notizen nach Themen mit Suche,
lokale Datenbank mit Sync zu Supabase. PWA/Offline-Start (Phase 2) und KI (Phase 4–5) folgen.

## Einrichtung

### 1. Supabase
1. Projekt anlegen (Region **Frankfurt / eu-central-1**).
2. **SQL Editor** → Inhalt von [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) ausführen.
3. **Authentication → URL Configuration**
   - Site URL: `http://localhost:3000` (später die Vercel-URL)
   - Redirect URLs: `http://localhost:3000/auth/callback` (später zusätzlich `https://<deine-app>.vercel.app/auth/callback`)
4. Login läuft nur per **E-Mail-Link** (Magic Link) – der ist in Supabase standardmäßig aktiv.

### 2. Lokale Umgebung
```bash
cp .env.example .env.local   # URL und Publishable Key aus Supabase eintragen
npm install
npm run dev
```
Dann http://localhost:3000 öffnen.

## Aufbau
- `src/lib/db.ts` – lokale Datenbank (IndexedDB über Dexie); die UI liest und schreibt nur hier
- `src/lib/sync.ts` – Abgleich mit Supabase (Push der geänderten Zeilen, Pull per Zeitstempel, Realtime)
- `src/lib/repo.ts` – Aktionen: Aufgaben, Notizen, Themen, Bilder (inkl. 3-Aufgaben-Regel)
- `src/proxy.ts` – Session-Erneuerung und Weiterleitung zu `/login`
- `src/components/` – Oberfläche (Tag, Backlog, Aufgaben, Notizen)
# El-Ma-ana
