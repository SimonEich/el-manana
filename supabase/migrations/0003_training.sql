-- El Mañana – Training pro Tag
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0001 und 0002).
--
-- Pro Tag ein Training (z. B. Rücken, Joggen) mit Übungen.
-- exercises: [{ "name": "Klimmzüge", "unit": "reps" | "min", "value": 12 | null }]
-- value ist freiwillig (geschaffte Wiederholungen bzw. Minuten).

create table public.workouts (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day         date not null,
  kind        text not null,
  done        boolean not null default false,
  exercises   jsonb not null default '[]'::jsonb,
  note        text,
  updated_at  timestamptz not null,
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz
);

create index workouts_sync on public.workouts (user_id, synced_at);
create index workouts_day  on public.workouts (user_id, day);

create trigger workouts_lww before insert or update on public.workouts
  for each row execute function public.lww_guard();

alter table public.workouts enable row level security;
create policy "own rows" on public.workouts
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.workouts;

-- KI-Änderungen an Trainings ins Änderungsprotokoll (für "rückgängig")
alter table public.change_log drop constraint if exists change_log_entity_check;
alter table public.change_log add constraint change_log_entity_check
  check (entity in ('tasks', 'notes', 'topics', 'workouts'));
