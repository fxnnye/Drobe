-- 0074: Team-Seite, Seiten mit Unterseiten und Blöcken, privater Bilderspeicher. Voraussetzung: 0071, 0072.
-- Lesen nur für das Team (RLS), geschrieben wird nur über die Funktionen hier.
-- Nichts wird endgültig gelöscht: Seiten und Blöcke wandern ins Archiv.
-- Gleichzeitiges Bearbeiten: jede Änderung nennt den Stand, von dem sie ausging; weicht der ab, wird nichts überschrieben.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.

create table if not exists public.team_page (
  id              uuid primary key default gen_random_uuid(),
  parent_id       uuid references public.team_page(id) on delete set null,
  title           text not null check (char_length(title) between 1 and 200),
  archived_at     timestamptz,
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default clock_timestamp(),
  edited_by       uuid references auth.users(id) on delete set null,
  edited_by_name  text,
  edited_at       timestamptz
);
create index if not exists team_page_parent on public.team_page (parent_id);

create table if not exists public.team_block (
  id              uuid primary key default gen_random_uuid(),
  page_id         uuid not null references public.team_page(id) on delete cascade,
  kind            text not null check (kind in ('heading', 'text', 'todo', 'bullet', 'link', 'image', 'divider')),
  body            text not null default '' check (char_length(body) <= 10000),
  url             text not null default '' check (url = '' or (char_length(url) <= 2000 and url ~* '^https?://[^[:space:]]+$')),
  path            text check (char_length(path) <= 200),  -- Bild im Speicher "team"
  done            boolean not null default false,
  done_by         uuid references auth.users(id) on delete set null,
  done_by_name    text,
  done_at         timestamptz,
  position        integer not null,
  archived_at     timestamptz,
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default clock_timestamp(),
  edited_by       uuid references auth.users(id) on delete set null,
  edited_by_name  text,
  edited_at       timestamptz
);
create index if not exists team_block_page on public.team_block (page_id, position);

alter table public.team_page enable row level security;
alter table public.team_block enable row level security;
revoke all on public.team_page, public.team_block from anon, authenticated;
grant select on public.team_page, public.team_block to authenticated;
drop policy if exists "Team liest Seiten" on public.team_page;
create policy "Team liest Seiten" on public.team_page for select to authenticated using (public.is_team());
drop policy if exists "Team liest Blöcke" on public.team_block;
create policy "Team liest Blöcke" on public.team_block for select to authenticated using (public.is_team());

-- ---------- Bilderspeicher: privat, nur fürs Team; hochladen nur in den eigenen Ordner, nichts ändern oder löschen ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team', 'team', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;
drop policy if exists "Team liest Team-Bilder" on storage.objects;
create policy "Team liest Team-Bilder" on storage.objects for select to authenticated using (bucket_id = 'team' and public.is_team());
drop policy if exists "Team lädt Team-Bilder hoch" on storage.objects;
create policy "Team lädt Team-Bilder hoch" on storage.objects for insert to authenticated
  with check (bucket_id = 'team' and public.is_team() and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Seiten ----------
create or replace function public.team_page_create(p_title text default 'Neue Seite', p_parent uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s public.team_page; t text := trim(coalesce(p_title, ''));
begin
  perform public.team_need();
  if char_length(t) not between 1 and 200 then raise exception 'Der Titel braucht 1 bis 200 Zeichen.'; end if;
  if p_parent is not null and not exists (select 1 from public.team_page where id = p_parent and archived_at is null) then
    raise exception 'Die übergeordnete Seite gibt es nicht mehr.';
  end if;
  insert into public.team_page (parent_id, title, created_by, created_by_name) values (p_parent, t, auth.uid(), public.team_me()) returning * into s;
  perform public.team_log('hat eine Seite angelegt', 'seite', s.id::text, s.title);
  return jsonb_build_object('ok', true, 'page', to_jsonb(s));
end $$;

create or replace function public.team_page_update(p_id uuid, p_patch jsonb, p_base jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s public.team_page; n public.team_page; cur jsonb; k text; clash text[] := '{}';
begin
  perform public.team_need();
  -- Verschieben nacheinander, sonst könnten zwei gleichzeitige Züge einen Ring bilden
  if p_patch ? 'parent_id' then perform pg_advisory_xact_lock(hashtext('team_page_tree')); end if;
  select * into s from public.team_page where id = p_id for update;
  if s.id is null then raise exception 'Seite nicht gefunden.'; end if;
  cur := to_jsonb(s);
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('title', 'parent_id') then raise exception 'Ungültiges Feld.'; end if;
    if (cur -> k) is distinct from (p_base -> k) and (cur -> k) is distinct from (p_patch -> k) then clash := clash || k; end if;
  end loop;
  if cardinality(clash) > 0 then return jsonb_build_object('ok', false, 'conflict', to_jsonb(clash), 'row', cur); end if;
  n := jsonb_populate_record(s, p_patch);
  n.title := trim(n.title);
  if n is not distinct from s then return jsonb_build_object('ok', true, 'row', cur); end if;
  if char_length(coalesce(n.title, '')) not between 1 and 200 then raise exception 'Der Titel braucht 1 bis 200 Zeichen.'; end if;
  if n.parent_id is not null and n.parent_id is distinct from s.parent_id then
    if not exists (select 1 from public.team_page where id = n.parent_id and archived_at is null) then raise exception 'Die übergeordnete Seite gibt es nicht mehr.'; end if;
    if exists (with recursive up as (
        select id, parent_id from public.team_page where id = n.parent_id
        union select p.id, p.parent_id from public.team_page p join up on p.id = up.parent_id)
      select 1 from up where id = p_id) then raise exception 'Eine Seite kann nicht unter sich selbst liegen.'; end if;
  end if;
  update public.team_page set title = n.title, parent_id = n.parent_id, edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now()
   where id = p_id returning * into n;
  perform public.team_log_once('hat eine Seite bearbeitet', 'seite', n.id::text, n.title);
  return jsonb_build_object('ok', true, 'row', to_jsonb(n));
end $$;

-- Archivieren nimmt die Unterseiten mit; Zurückholen bringt genau die wieder, die zusammen archiviert wurden
create or replace function public.team_page_archive(p_id uuid, p_archived boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s public.team_page; stamp timestamptz; n integer;
begin
  perform public.team_need();
  perform pg_advisory_xact_lock(hashtext('team_page_tree'));
  select * into s from public.team_page where id = p_id for update;
  if s.id is null then raise exception 'Seite nicht gefunden.'; end if;
  if (s.archived_at is not null) = p_archived then return jsonb_build_object('ok', true, 'count', 0); end if;
  stamp := case when p_archived then clock_timestamp() else s.archived_at end;
  with recursive down as (
    select id from public.team_page where id = p_id
    union select p.id from public.team_page p join down d on p.parent_id = d.id
     where p.archived_at is not distinct from (case when p_archived then null else stamp end))
  update public.team_page t set archived_at = case when p_archived then stamp end, edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now()
    from down where t.id = down.id;
  get diagnostics n = row_count;
  if not p_archived then
    update public.team_page set parent_id = null where id = p_id and parent_id in (select id from public.team_page where archived_at is not null);
  end if;
  perform public.team_log(case when p_archived then 'hat eine Seite archiviert' else 'hat eine Seite zurückgeholt' end, 'seite', p_id::text, s.title);
  return jsonb_build_object('ok', true, 'count', n);
end $$;

-- ---------- Blöcke ----------
create or replace function public.team_block_touched(p_page uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.team_log_once('hat eine Seite bearbeitet', 'seite', p_page::text, (select title from public.team_page where id = p_page));
end $$;
revoke all on function public.team_block_touched(uuid) from public, anon, authenticated;

-- p_after: unter diesem Block einfügen, sonst ans Ende
create or replace function public.team_block_add(p_page uuid, p_kind text, p_after uuid default null, p_body text default '', p_url text default '', p_path text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare b public.team_block; pos integer;
begin
  perform public.team_need();
  perform 1 from public.team_page where id = p_page and archived_at is null for update; -- Reihenfolge je Seite nacheinander
  if not found then raise exception 'Die Seite gibt es nicht mehr.'; end if;
  if p_kind = 'image' then
    if p_path is null or p_path !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]{1,80}$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'team' and o.name = p_path) then
      raise exception 'Das Bild wurde nicht gefunden.';
    end if;
  elsif p_path is not null then raise exception 'Ungültiger Block.';
  end if;
  select position into pos from public.team_block where id = p_after and page_id = p_page;
  if pos is null then
    select coalesce(max(position), 0) + 1 into pos from public.team_block where page_id = p_page;
  else
    pos := pos + 1;
    update public.team_block set position = position + 1 where page_id = p_page and position >= pos;
  end if;
  insert into public.team_block (page_id, kind, body, url, path, position, created_by, created_by_name)
  values (p_page, p_kind, coalesce(p_body, ''), trim(coalesce(p_url, '')), p_path, pos, auth.uid(), public.team_me()) returning * into b;
  perform public.team_block_touched(p_page);
  return jsonb_build_object('ok', true, 'block', to_jsonb(b));
end $$;

create or replace function public.team_block_update(p_id uuid, p_patch jsonb, p_base jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare b public.team_block; n public.team_block; cur jsonb; k text; clash text[] := '{}';
begin
  perform public.team_need();
  select * into b from public.team_block where id = p_id for update;
  if b.id is null then raise exception 'Block nicht gefunden.'; end if;
  cur := to_jsonb(b);
  -- inzwischen entfernt: nicht still in den Papierkorb schreiben
  if b.archived_at is not null then return jsonb_build_object('ok', false, 'gone', true, 'conflict', '[]'::jsonb, 'row', cur); end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('kind', 'body', 'url') then raise exception 'Ungültiges Feld.'; end if;
    if (cur -> k) is distinct from (p_base -> k) and (cur -> k) is distinct from (p_patch -> k) then clash := clash || k; end if;
  end loop;
  if cardinality(clash) > 0 then return jsonb_build_object('ok', false, 'conflict', to_jsonb(clash), 'row', cur); end if;
  n := jsonb_populate_record(b, p_patch);
  n.url := trim(n.url);
  if n is not distinct from b then return jsonb_build_object('ok', true, 'row', cur); end if;
  if n.kind <> b.kind and 'image' in (n.kind, b.kind) then raise exception 'Ein Bild-Block bleibt ein Bild-Block.'; end if;
  if char_length(coalesce(n.body, '')) > 10000 then raise exception 'Der Text ist zu lang.'; end if;
  if n.url <> '' and (char_length(n.url) > 2000 or n.url !~* '^https?://[^[:space:]]+$') then raise exception 'Der Link muss mit http:// oder https:// beginnen.'; end if;
  -- das erste Ausfüllen eines eigenen neuen Blocks gilt noch als Schreiben, nicht als Bearbeitung
  if b.edited_at is null and b.created_by = auth.uid() and b.created_at > clock_timestamp() - interval '10 minutes' then
    update public.team_block set kind = n.kind, body = coalesce(n.body, ''), url = coalesce(n.url, '') where id = p_id returning * into n;
  else
    update public.team_block set kind = n.kind, body = coalesce(n.body, ''), url = coalesce(n.url, ''),
           edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now() where id = p_id returning * into n;
  end if;
  perform public.team_block_touched(n.page_id);
  return jsonb_build_object('ok', true, 'row', to_jsonb(n));
end $$;

create or replace function public.team_block_done(p_id uuid, p_done boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare b public.team_block;
begin
  perform public.team_need();
  update public.team_block set done = p_done, done_by = case when p_done then auth.uid() end,
         done_by_name = case when p_done then public.team_me() end, done_at = case when p_done then now() end
   where id = p_id and kind = 'todo' and archived_at is null and done <> p_done returning * into b;
  if b.id is not null then perform public.team_block_touched(b.page_id); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Einen Platz nach oben (-1) oder unten (1)
create or replace function public.team_block_move(p_id uuid, p_step integer) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare b public.team_block; o public.team_block;
begin
  perform public.team_need();
  if p_step is null or p_step not in (-1, 1) then raise exception 'Ungültiger Schritt.'; end if;
  perform 1 from public.team_page p join public.team_block x on x.page_id = p.id where x.id = p_id for update of p;
  select * into b from public.team_block where id = p_id and archived_at is null;
  if b.id is null then raise exception 'Der Block wurde inzwischen entfernt.'; end if;
  if p_step < 0 then
    select * into o from public.team_block where page_id = b.page_id and archived_at is null and position < b.position order by position desc limit 1;
  else
    select * into o from public.team_block where page_id = b.page_id and archived_at is null and position > b.position order by position limit 1;
  end if;
  if o.id is not null then
    update public.team_block set position = case when id = b.id then o.position else b.position end where id in (b.id, o.id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_block_archive(p_id uuid, p_archived boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare b public.team_block;
begin
  perform public.team_need();
  update public.team_block set archived_at = case when p_archived then now() end, edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now()
   where id = p_id and (archived_at is null) = p_archived returning * into b;
  if b.id is not null then perform public.team_block_touched(b.page_id); end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.team_page_create(text, uuid), public.team_page_update(uuid, jsonb, jsonb), public.team_page_archive(uuid, boolean),
  public.team_block_add(uuid, text, uuid, text, text, text), public.team_block_update(uuid, jsonb, jsonb), public.team_block_done(uuid, boolean),
  public.team_block_move(uuid, integer), public.team_block_archive(uuid, boolean) from public, anon;
grant execute on function public.team_page_create(text, uuid), public.team_page_update(uuid, jsonb, jsonb), public.team_page_archive(uuid, boolean),
  public.team_block_add(uuid, text, uuid, text, text, text), public.team_block_update(uuid, jsonb, jsonb), public.team_block_done(uuid, boolean),
  public.team_block_move(uuid, integer), public.team_block_archive(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
