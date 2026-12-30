-- El Mañana – Aufgaben ein Thema geben (dieselben Themen wie bei den Notizen)
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0011).
-- Ohne Fremdschlüssel, wie project_id und milestone_id.

alter table public.tasks add column if not exists topic_id uuid;
