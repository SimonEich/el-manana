-- El Mañana – Links an Aufgaben und Notizen
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0008).
-- links: [{ "url": "https://…", "label": "Lagersystem" | null }]

alter table public.tasks add column if not exists links jsonb;
alter table public.notes add column if not exists links jsonb;
