-- El Mañana – Deadline (Fälligkeitsdatum) für Aufgaben
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0007).

alter table public.tasks add column if not exists deadline date;
create index if not exists tasks_deadline on public.tasks (user_id, deadline);
