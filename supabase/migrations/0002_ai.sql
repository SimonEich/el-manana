-- El Mañana – KI-Anbindung (Phase 4)
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0001_init.sql).

-- ---------------------------------------------------------------------------
-- Zugangsschlüssel für den Claude-Connector
-- Gespeichert wird nur der SHA-256-Hash; den Schlüssel selbst sieht man nur einmal beim Erstellen.
-- ---------------------------------------------------------------------------

create table public.api_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null default 'Claude',
  token_hash    text not null unique,
  token_hint    text not null,          -- letzte 4 Zeichen, zum Wiedererkennen
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);

create index api_tokens_user on public.api_tokens (user_id);

alter table public.api_tokens enable row level security;

create policy "own tokens" on public.api_tokens
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Änderungsprotokoll: jede Änderung der KI, damit sie rückgängig gemacht werden kann.
-- Geschrieben wird nur serverseitig (Secret Key); Nutzer dürfen ihre Einträge lesen.
-- ---------------------------------------------------------------------------

create table public.change_log (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  batch_id    uuid not null,            -- alle Änderungen eines KI-Aufrufs
  actor       text not null check (actor in ('user', 'ai')),
  entity      text not null check (entity in ('tasks', 'notes', 'topics')),
  entity_id   uuid not null,
  before      jsonb,                    -- null = Zeile wurde neu angelegt
  after       jsonb,
  summary     text,
  created_at  timestamptz not null default now(),
  undone_at   timestamptz
);

create index change_log_user_batch on public.change_log (user_id, created_at desc);

alter table public.change_log enable row level security;

create policy "read own log" on public.change_log
  for select to authenticated
  using ((select auth.uid()) = user_id);
