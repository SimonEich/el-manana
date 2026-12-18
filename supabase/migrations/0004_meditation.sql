-- El Mañana – Meditation pro Tag
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0003).
--
-- Pro Tag ein Eintrag: meditiert ja/nein und optional die Minuten.

create table public.meditations (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day         date not null,
  done        boolean not null default false,
  minutes     smallint check (minutes between 1 and 600),
  updated_at  timestamptz not null,
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz
);

create index meditations_sync on public.meditations (user_id, synced_at);
create index meditations_day  on public.meditations (user_id, day);

create trigger meditations_lww before insert or update on public.meditations
  for each row execute function public.lww_guard();

alter table public.meditations enable row level security;
create policy "own rows" on public.meditations
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.meditations;

-- KI-Änderungen an Meditationen ins Änderungsprotokoll (für "rückgängig")
alter table public.change_log drop constraint if exists change_log_entity_check;
alter table public.change_log add constraint change_log_entity_check
  check (entity in ('tasks', 'notes', 'topics', 'workouts', 'meditations'));
