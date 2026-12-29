-- El Mañana – Notizen an Meilensteine hängen
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0010).

alter table public.notes add column if not exists milestone_id uuid;
