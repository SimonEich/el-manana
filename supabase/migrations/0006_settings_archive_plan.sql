-- El Mañana – Einstellungen (Trainings-Wochenplan, Kalender), Notiz-Archiv
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0005).

-- Einstellungen pro Nutzer als Schlüssel/Wert (z. B. training_plan, calendars)
create table public.user_settings (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key         text not null check (key ~ '^[a-z_]{1,40}$'),
  value       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null,
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz
);

create index user_settings_sync on public.user_settings (user_id, synced_at);
create index user_settings_key  on public.user_settings (user_id, key);

create trigger user_settings_lww before insert or update on public.user_settings
  for each row execute function public.lww_guard();

alter table public.user_settings enable row level security;
create policy "own rows" on public.user_settings
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.user_settings;

-- Notizen werden archiviert statt gelöscht
alter table public.notes add column if not exists archived_at timestamptz;

-- Trainings, die aus dem Wochenplan stammen (werden bei Planänderung angepasst)
alter table public.workouts add column if not exists from_plan boolean not null default false;

alter table public.change_log drop constraint if exists change_log_entity_check;
alter table public.change_log add constraint change_log_entity_check
  check (entity in ('tasks', 'notes', 'topics', 'workouts', 'meditations', 'locations', 'user_settings'));
