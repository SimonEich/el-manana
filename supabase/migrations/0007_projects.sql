-- El Mañana – Projekte mit Meilensteinen und Terminen, freies Trainings-Emoji
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0006).

create table public.projects (
  id           uuid primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 80),
  emoji        text not null default '📁' check (char_length(emoji) <= 16),
  note         text,
  archived_at  timestamptz,
  updated_at   timestamptz not null,
  synced_at    timestamptz not null default clock_timestamp(),
  deleted_at   timestamptz
);

-- Meilensteine (kind = milestone) und Termine (kind = event) eines Projekts
create table public.project_items (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id  uuid not null,
  kind        text not null check (kind in ('milestone', 'event')),
  title       text not null check (char_length(title) between 1 and 200),
  day         date not null,
  time        text check (time is null or time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  done        boolean not null default false,
  updated_at  timestamptz not null,
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz
);

create index projects_sync      on public.projects (user_id, synced_at);
create index project_items_sync on public.project_items (user_id, synced_at);
create index project_items_day  on public.project_items (user_id, day);

create trigger projects_lww before insert or update on public.projects
  for each row execute function public.lww_guard();
create trigger project_items_lww before insert or update on public.project_items
  for each row execute function public.lww_guard();

alter table public.projects enable row level security;
alter table public.project_items enable row level security;
create policy "own rows" on public.projects
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.project_items
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.projects;
alter publication supabase_realtime add table public.project_items;

-- Zuordnung von Aufgaben und Notizen (ohne Fremdschlüssel, damit die Offline-Synchronisation
-- in beliebiger Reihenfolge hochladen kann)
alter table public.tasks add column if not exists project_id uuid;
alter table public.notes add column if not exists project_id uuid;
create index if not exists tasks_project on public.tasks (user_id, project_id);
create index if not exists notes_project on public.notes (user_id, project_id);

-- Eigenes Emoji pro Training
alter table public.workouts add column if not exists emoji text check (emoji is null or char_length(emoji) <= 16);

alter table public.change_log drop constraint if exists change_log_entity_check;
alter table public.change_log add constraint change_log_entity_check
  check (entity in ('tasks', 'notes', 'topics', 'workouts', 'meditations', 'locations', 'user_settings', 'projects', 'project_items'));
