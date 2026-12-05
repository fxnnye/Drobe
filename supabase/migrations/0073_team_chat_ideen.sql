-- 0073: Team-Seite, Chat (Kanäle, Antworten, Reaktionen, Anpinnen) und Ideen (Ordner). Voraussetzung: 0071, 0072.
-- Lesen nur für das Team (RLS), geschrieben wird nur über die Funktionen hier.
-- Live: nur team_message wird für Supabase Realtime freigeschaltet; dort wird nie eine Zeile entfernt
-- (gelöschte Nachrichten werden geleert), damit jede Änderung durch die Leserechte läuft.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.

create table if not exists public.team_channel (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 30),
  position   integer not null default 100,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists team_channel_name on public.team_channel (lower(name));
insert into public.team_channel (name, position) values ('Ideen', 1), ('Features', 2), ('Marketing', 3), ('Sonstiges', 4) on conflict do nothing;

create table if not exists public.team_folder (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 30),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create unique index if not exists team_folder_name on public.team_folder (lower(name));
insert into public.team_folder (name) values ('Marketing'), ('Technisches'), ('Design'), ('Sonstiges') on conflict do nothing;

create table if not exists public.team_idea (
  id              uuid primary key default gen_random_uuid(),
  folder          uuid references public.team_folder(id) on delete set null,
  title           text not null check (char_length(title) between 1 and 200),
  body            text not null default '' check (char_length(body) <= 10000),
  archived_at     timestamptz,
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default clock_timestamp(),
  edited_by       uuid references auth.users(id) on delete set null,
  edited_by_name  text,
  edited_at       timestamptz
);

create table if not exists public.team_message (
  id              uuid primary key default gen_random_uuid(),
  channel_id      uuid not null references public.team_channel(id) on delete cascade,
  parent_id       uuid references public.team_message(id) on delete cascade, -- Antwort in einem Thread
  body            text not null check (char_length(body) <= 4000),
  reactions       jsonb not null default '{}'::jsonb,                        -- { "👍": ["<Konto>", …] }
  pinned_at       timestamptz,
  pinned_by       uuid references auth.users(id) on delete set null,
  pinned_by_name  text,
  task_id         uuid references public.team_task(id) on delete set null,   -- daraus entstandene Aufgabe
  idea_id         uuid references public.team_idea(id) on delete set null,   -- daraus entstandene Idee
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default clock_timestamp(),
  edited_by       uuid references auth.users(id) on delete set null,
  edited_by_name  text,
  edited_at       timestamptz,
  deleted_at      timestamptz,
  check (deleted_at is not null or char_length(body) >= 1)
);
create index if not exists team_message_channel on public.team_message (channel_id, created_at desc);
create index if not exists team_message_parent on public.team_message (parent_id) where parent_id is not null;
create index if not exists team_message_pinned on public.team_message (channel_id) where pinned_at is not null;

alter table public.team_channel enable row level security;
alter table public.team_folder enable row level security;
alter table public.team_idea enable row level security;
alter table public.team_message enable row level security;
revoke all on public.team_channel, public.team_folder, public.team_idea, public.team_message from anon, authenticated;
grant select on public.team_channel, public.team_folder, public.team_idea, public.team_message to authenticated;
drop policy if exists "Team liest Kanäle" on public.team_channel;
create policy "Team liest Kanäle" on public.team_channel for select to authenticated using (public.is_team());
drop policy if exists "Team liest Ordner" on public.team_folder;
create policy "Team liest Ordner" on public.team_folder for select to authenticated using (public.is_team());
drop policy if exists "Team liest Ideen" on public.team_idea;
create policy "Team liest Ideen" on public.team_idea for select to authenticated using (public.is_team());
drop policy if exists "Team liest Nachrichten" on public.team_message;
create policy "Team liest Nachrichten" on public.team_message for select to authenticated using (public.is_team());

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_message') then
    alter publication supabase_realtime add table public.team_message;
  end if;
end $$;

-- ---------- Kanäle und Ordner ----------
create or replace function public.team_channel_add(p_name text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare n text := trim(p_name); c uuid;
begin
  perform public.team_need();
  if n is null or char_length(n) not between 1 and 30 then raise exception 'Der Name braucht 1 bis 30 Zeichen.'; end if;
  select id into c from public.team_channel where lower(name) = lower(n);
  if c is null then
    insert into public.team_channel (name, created_by) values (n, auth.uid()) returning id into c;
    perform public.team_log('hat einen Kanal angelegt', 'kanal', c::text, n);
  end if;
  return jsonb_build_object('ok', true, 'id', c);
end $$;

create or replace function public.team_folder_add(p_name text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare n text := trim(p_name); c uuid;
begin
  perform public.team_need();
  if n is null or char_length(n) not between 1 and 30 then raise exception 'Der Name braucht 1 bis 30 Zeichen.'; end if;
  select id into c from public.team_folder where lower(name) = lower(n);
  if c is null then
    insert into public.team_folder (name, created_by) values (n, auth.uid()) returning id into c;
    perform public.team_log('hat einen Ideen-Ordner angelegt', 'ordner', c::text, n);
  end if;
  return jsonb_build_object('ok', true, 'id', c);
end $$;

-- ---------- Nachrichten ----------
create or replace function public.team_message_send(p_channel uuid, p_body text, p_parent uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare m public.team_message; ch text; text_ text := trim(both E' \n\r\t' from coalesce(p_body, ''));
begin
  perform public.team_need();
  if char_length(text_) not between 1 and 4000 then raise exception 'Eine Nachricht braucht 1 bis 4000 Zeichen.'; end if;
  select name into ch from public.team_channel where id = p_channel;
  if ch is null then raise exception 'Kanal nicht gefunden.'; end if;
  if p_parent is not null and not exists (select 1 from public.team_message where id = p_parent and channel_id = p_channel and parent_id is null) then
    raise exception 'Darauf lässt sich nicht antworten.';
  end if;
  insert into public.team_message (channel_id, parent_id, body, created_by, created_by_name)
  values (p_channel, p_parent, text_, auth.uid(), public.team_me()) returning * into m;
  perform public.team_log_once('hat im Chat geschrieben', 'chat', p_channel::text, ch);
  return jsonb_build_object('ok', true, 'message', to_jsonb(m));
end $$;

create or replace function public.team_message_edit(p_id uuid, p_body text, p_base text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare m public.team_message; text_ text := trim(both E' \n\r\t' from coalesce(p_body, ''));
begin
  perform public.team_need();
  if char_length(text_) not between 1 and 4000 then raise exception 'Eine Nachricht braucht 1 bis 4000 Zeichen.'; end if;
  select * into m from public.team_message where id = p_id and deleted_at is null for update;
  if m.id is null then raise exception 'Die Nachricht wurde inzwischen gelöscht.'; end if;
  if m.created_by is distinct from auth.uid() then raise exception 'Nur eigene Nachrichten lassen sich ändern.'; end if;
  if m.body is distinct from p_base and m.body <> text_ then return jsonb_build_object('ok', false, 'current', m.body); end if;
  if m.body <> text_ then
    update public.team_message set body = text_, edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now() where id = p_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_message_delete(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.team_need();
  update public.team_message set body = '', reactions = '{}'::jsonb, pinned_at = null, pinned_by = null, pinned_by_name = null,
         deleted_at = now(), edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now()
   where id = p_id and deleted_at is null and (created_by = auth.uid() or public.is_admin());
  if not found then raise exception 'Das ist nicht möglich.'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_message_react(p_id uuid, p_emoji text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r jsonb; who jsonb; me text := auth.uid()::text;
begin
  perform public.team_need();
  if p_emoji is null or p_emoji not in ('👍', '❤️', '😂', '🎉', '👀', '✅') then raise exception 'Ungültige Reaktion.'; end if;
  select reactions into r from public.team_message where id = p_id and deleted_at is null for update;
  if r is null then raise exception 'Die Nachricht wurde inzwischen gelöscht.'; end if;
  who := coalesce(r -> p_emoji, '[]'::jsonb);
  if who ? me then who := who - me; else who := who || to_jsonb(me); end if;
  if jsonb_array_length(who) = 0 then r := r - p_emoji; else r := jsonb_set(r, array[p_emoji], who); end if;
  update public.team_message set reactions = r where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_message_pin(p_id uuid, p_pinned boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare m public.team_message;
begin
  perform public.team_need();
  update public.team_message set pinned_at = case when p_pinned then now() end, pinned_by = case when p_pinned then auth.uid() end,
         pinned_by_name = case when p_pinned then public.team_me() end
   where id = p_id and deleted_at is null and (pinned_at is null) = p_pinned returning * into m;
  if m.id is not null and p_pinned then perform public.team_log('hat eine Nachricht angepinnt', 'chat', m.channel_id::text, left(m.body, 80)); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Nachricht in eine Aufgabe oder Idee umwandeln; ein zweiter Klick legt nichts doppelt an
create or replace function public.team_message_to_task(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare m public.team_message; t uuid; head text; ch text;
begin
  perform public.team_need();
  select * into m from public.team_message where id = p_id and deleted_at is null for update;
  if m.id is null then raise exception 'Die Nachricht wurde inzwischen gelöscht.'; end if;
  if exists (select 1 from public.team_task where id = m.task_id) then return jsonb_build_object('ok', true, 'id', m.task_id, 'new', false); end if;
  select name into ch from public.team_channel where id = m.channel_id;
  head := left(trim(split_part(m.body, E'\n', 1)), 200);
  t := (public.team_task_create(head) -> 'task' ->> 'id')::uuid;
  update public.team_task set description = left(m.body || E'\n\nAus dem Chat „' || ch || '“, von ' || coalesce(m.created_by_name, '?') || ' am ' ||
         to_char(m.created_at at time zone 'Europe/Berlin', 'DD.MM.YYYY'), 5000) where id = t;
  update public.team_message set task_id = t where id = p_id;
  return jsonb_build_object('ok', true, 'id', t, 'new', true);
end $$;

-- ---------- Ideen ----------
create or replace function public.team_idea_create(p_title text, p_folder uuid default null, p_body text default '') returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare i public.team_idea;
begin
  perform public.team_need();
  if char_length(trim(coalesce(p_title, ''))) not between 1 and 200 then raise exception 'Der Titel braucht 1 bis 200 Zeichen.'; end if;
  insert into public.team_idea (title, folder, body, created_by, created_by_name)
  values (trim(p_title), p_folder, coalesce(p_body, ''), auth.uid(), public.team_me()) returning * into i;
  perform public.team_log('hat eine Idee angelegt', 'idee', i.id::text, i.title);
  return jsonb_build_object('ok', true, 'idea', to_jsonb(i));
end $$;

create or replace function public.team_message_to_idea(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare m public.team_message; i uuid; ch text; f uuid;
begin
  perform public.team_need();
  select * into m from public.team_message where id = p_id and deleted_at is null for update;
  if m.id is null then raise exception 'Die Nachricht wurde inzwischen gelöscht.'; end if;
  if exists (select 1 from public.team_idea where id = m.idea_id) then return jsonb_build_object('ok', true, 'id', m.idea_id, 'new', false); end if;
  select name into ch from public.team_channel where id = m.channel_id;
  select id into f from public.team_folder where lower(name) = lower(ch); -- gleichnamiger Ordner, sonst ohne Ordner
  i := (public.team_idea_create(left(trim(split_part(m.body, E'\n', 1)), 200), f, m.body) -> 'idea' ->> 'id')::uuid;
  update public.team_message set idea_id = i where id = p_id;
  return jsonb_build_object('ok', true, 'id', i, 'new', true, 'folder', (select name from public.team_folder where id = f));
end $$;

create or replace function public.team_idea_update(p_id uuid, p_patch jsonb, p_base jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare i public.team_idea; n public.team_idea; cur jsonb; k text; clash text[] := '{}';
begin
  perform public.team_need();
  select * into i from public.team_idea where id = p_id for update;
  if i.id is null then raise exception 'Idee nicht gefunden.'; end if;
  cur := to_jsonb(i);
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('title', 'body', 'folder') then raise exception 'Ungültiges Feld.'; end if;
    if (cur -> k) is distinct from (p_base -> k) and (cur -> k) is distinct from (p_patch -> k) then clash := clash || k; end if;
  end loop;
  if cardinality(clash) > 0 then return jsonb_build_object('ok', false, 'conflict', to_jsonb(clash), 'row', cur); end if;
  n := jsonb_populate_record(i, p_patch);
  n.title := trim(n.title);
  if n is not distinct from i then return jsonb_build_object('ok', true, 'row', cur); end if;
  if char_length(coalesce(n.title, '')) not between 1 and 200 then raise exception 'Der Titel braucht 1 bis 200 Zeichen.'; end if;
  update public.team_idea set title = n.title, body = coalesce(n.body, ''), folder = n.folder,
         edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now() where id = p_id returning * into n;
  perform public.team_log_once('hat eine Idee bearbeitet', 'idee', n.id::text, n.title);
  return jsonb_build_object('ok', true, 'row', to_jsonb(n));
end $$;

create or replace function public.team_idea_archive(p_id uuid, p_archived boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare i public.team_idea;
begin
  perform public.team_need();
  update public.team_idea set archived_at = case when p_archived then now() end, edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now()
   where id = p_id and (archived_at is null) = p_archived returning * into i;
  if i.id is not null then
    perform public.team_log(case when p_archived then 'hat eine Idee archiviert' else 'hat eine Idee zurückgeholt' end, 'idee', i.id::text, i.title);
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.team_channel_add(text), public.team_folder_add(text), public.team_message_send(uuid, text, uuid), public.team_message_edit(uuid, text, text),
  public.team_message_delete(uuid), public.team_message_react(uuid, text), public.team_message_pin(uuid, boolean), public.team_message_to_task(uuid),
  public.team_message_to_idea(uuid), public.team_idea_create(text, uuid, text), public.team_idea_update(uuid, jsonb, jsonb), public.team_idea_archive(uuid, boolean) from public, anon;
grant execute on function public.team_channel_add(text), public.team_folder_add(text), public.team_message_send(uuid, text, uuid), public.team_message_edit(uuid, text, text),
  public.team_message_delete(uuid), public.team_message_react(uuid, text), public.team_message_pin(uuid, boolean), public.team_message_to_task(uuid),
  public.team_message_to_idea(uuid), public.team_idea_create(text, uuid, text), public.team_idea_update(uuid, jsonb, jsonb), public.team_idea_archive(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
