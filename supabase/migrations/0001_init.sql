-- El Mañana – Grundschema (Phase 1)
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.
--
-- Sync-Modell (siehe SPEC.md, 2.1):
--   * IDs werden auf dem Client erzeugt (UUID).
--   * updated_at  = Zeitpunkt der Änderung auf dem Gerät (für Last-Write-Wins).
--   * synced_at   = Zeitpunkt, an dem der Server die Zeile gespeichert hat (Cursor zum Abholen).
--   * deleted_at  = Soft Delete, damit Löschungen auf andere Geräte kommen.

-- ---------------------------------------------------------------------------
-- Hilfsfunktionen
-- ---------------------------------------------------------------------------

-- Ältere Änderungen überschreiben neuere nicht (Last-Write-Wins).
-- synced_at wird immer vom Server gesetzt.
create or replace function public.lww_guard()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id then
      raise exception 'user_id darf nicht geändert werden';
    end if;
    if new.updated_at < old.updated_at then
      return null; -- ältere Änderung verwerfen, Zeile bleibt unverändert
    end if;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------

create table public.topics (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null,
  color       text,
  updated_at  timestamptz not null,
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz
);

create table public.tasks (
  id           uuid primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title        text not null,
  status       text not null default 'open' check (status in ('open', 'done')),
  size         text check (size in ('S', 'M', 'L')),
  size_source  text check (size_source in ('user', 'ai')),
  day          date,                                   -- null = Backlog
  slot         smallint check (slot between 1 and 3),  -- Platz 1–3 am Tag
  origin_day   date,                                   -- Tag, an dem die Aufgabe zuerst geplant war
  position     double precision not null default 0,    -- Reihenfolge im Backlog
  updated_at   timestamptz not null,
  synced_at    timestamptz not null default clock_timestamp(),
  deleted_at   timestamptz,
  constraint tasks_day_slot_together check ((day is null) = (slot is null))
);

-- Maximal 3 Aufgaben pro Tag: jeder Slot eines Tages nur einmal belegt.
create unique index tasks_one_per_slot
  on public.tasks (user_id, day, slot)
  where deleted_at is null and day is not null;

create table public.notes (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day         date not null,
  topic_id    uuid references public.topics (id) on delete set null,
  content     text not null default '',
  position    double precision not null default 0,
  updated_at  timestamptz not null,
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz
);

create table public.note_images (
  id            uuid primary key,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id       uuid not null references public.notes (id) on delete cascade,
  storage_path  text not null,  -- <user_id>/<id>.<ext> im Bucket "note-images"
  updated_at    timestamptz not null,
  synced_at     timestamptz not null default clock_timestamp(),
  deleted_at    timestamptz
);

-- Indizes für den Sync (alles seit dem letzten Abholen) und typische Abfragen
create index topics_sync      on public.topics      (user_id, synced_at);
create index tasks_sync       on public.tasks       (user_id, synced_at);
create index notes_sync       on public.notes       (user_id, synced_at);
create index note_images_sync on public.note_images (user_id, synced_at);
create index notes_day        on public.notes       (user_id, day);
create index notes_topic      on public.notes       (user_id, topic_id);

-- Trigger
create trigger topics_lww      before insert or update on public.topics      for each row execute function public.lww_guard();
create trigger tasks_lww       before insert or update on public.tasks       for each row execute function public.lww_guard();
create trigger notes_lww       before insert or update on public.notes       for each row execute function public.lww_guard();
create trigger note_images_lww before insert or update on public.note_images for each row execute function public.lww_guard();

-- ---------------------------------------------------------------------------
-- Row Level Security: jeder sieht und ändert nur seine eigenen Zeilen
-- ---------------------------------------------------------------------------

alter table public.topics      enable row level security;
alter table public.tasks       enable row level security;
alter table public.notes       enable row level security;
alter table public.note_images enable row level security;

create policy "own rows" on public.topics
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.tasks
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.notes
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.note_images
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Realtime: andere Geräte bekommen Änderungen sofort mit
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.topics, public.tasks, public.notes, public.note_images;

-- ---------------------------------------------------------------------------
-- Storage für Bilder (privat, Ordner pro Nutzer)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('note-images', 'note-images', false)
on conflict (id) do nothing;

create policy "own images read" on storage.objects
  for select to authenticated
  using (bucket_id = 'note-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own images write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'note-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own images delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'note-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
