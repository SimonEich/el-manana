-- El Mañana – Aufgaben an Meilensteine hängen
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0009).
-- Ohne Fremdschlüssel, wie project_id: die Synchronisation lädt in beliebiger Reihenfolge hoch.

alter table public.tasks add column if not exists milestone_id uuid;
