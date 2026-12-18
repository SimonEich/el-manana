-- El Mañana – Aufenthaltsland pro Tag
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0004).
--
-- country = ISO-3166-Ländercode (z. B. CH, DE, IT); pro Tag ein Eintrag.

create table public.locations (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day         date not null,
  country     text not null check (country ~ '^[A-Z]{2}$'),
  updated_at  timestamptz not null,
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz
);

create index locations_sync on public.locations (user_id, synced_at);
create index locations_day  on public.locations (user_id, day);

create trigger locations_lww before insert or update on public.locations
  for each row execute function public.lww_guard();

alter table public.locations enable row level security;
create policy "own rows" on public.locations
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.locations;

-- KI-Änderungen an Ländern ins Änderungsprotokoll (für "rückgängig")
alter table public.change_log drop constraint if exists change_log_entity_check;
alter table public.change_log add constraint change_log_entity_check
  check (entity in ('tasks', 'notes', 'topics', 'workouts', 'meditations', 'locations'));
