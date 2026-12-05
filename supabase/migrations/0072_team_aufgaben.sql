-- 0072: Team-Seite, To-dos: Aufgaben mit Checkliste, Kommentaren und Kategorien.
-- Lesen nur für das Team (RLS), geschrieben wird nur über die Funktionen hier; Autor und Zeitpunkt setzt die Datenbank.
-- Nichts wird unbemerkt überschrieben: beim Speichern schickt die Seite mit, was sie vorher gesehen hat.
-- Gelöscht wird nicht, Aufgaben wandern ins Archiv. Voraussetzung: 0071. Bestehende Tabellen bleiben unverändert.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.

create table if not exists public.team_category (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 30),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists team_category_name on public.team_category (lower(name));
insert into public.team_category (name) values ('App'), ('Design'), ('Marketing'), ('Recht') on conflict do nothing;

create table if not exists public.team_task (
  id              uuid primary key default gen_random_uuid(),
  title           text not null check (char_length(title) between 1 and 200),
  description     text not null default '' check (char_length(description) <= 5000),
  status          text not null default 'offen' check (status in ('offen', 'arbeit', 'erledigt')),
  assignee        uuid references auth.users(id) on delete set null,
  priority        smallint not null default 2 check (priority between 1 and 3), -- 1 niedrig, 2 normal, 3 hoch
  due             date,
  category        uuid references public.team_category(id) on delete set null,
  position        integer not null default 0,
  done_at         timestamptz,
  archived_at     timestamptz,
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default now(),
  edited_by       uuid references auth.users(id) on delete set null,
  edited_by_name  text,
  edited_at       timestamptz
);
create index if not exists team_task_board on public.team_task (status, position) where archived_at is null;

create table if not exists public.team_check (
  id              uuid primary key default gen_random_uuid(),
  task_id         uuid not null references public.team_task(id) on delete cascade,
  body            text not null check (char_length(body) between 1 and 300),
  done            boolean not null default false,
  done_by         uuid references auth.users(id) on delete set null,
  done_by_name    text,
  done_at         timestamptz,
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default clock_timestamp(),
  edited_by       uuid references auth.users(id) on delete set null,
  edited_by_name  text,
  edited_at       timestamptz,
  deleted_at      timestamptz
);
create index if not exists team_check_task on public.team_check (task_id, created_at);

create table if not exists public.team_comment (
  id              uuid primary key default gen_random_uuid(),
  task_id         uuid not null references public.team_task(id) on delete cascade,
  body            text not null check (char_length(body) between 1 and 4000),
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default clock_timestamp(),
  edited_by       uuid references auth.users(id) on delete set null,
  edited_by_name  text,
  edited_at       timestamptz,
  deleted_at      timestamptz
);
create index if not exists team_comment_task on public.team_comment (task_id, created_at);

alter table public.team_category enable row level security;
alter table public.team_task enable row level security;
alter table public.team_check enable row level security;
alter table public.team_comment enable row level security;
revoke all on public.team_category, public.team_task, public.team_check, public.team_comment from anon, authenticated;
grant select on public.team_category, public.team_task, public.team_check, public.team_comment to authenticated;
drop policy if exists "Team liest Kategorien" on public.team_category;
create policy "Team liest Kategorien" on public.team_category for select to authenticated using (public.is_team());
drop policy if exists "Team liest Aufgaben" on public.team_task;
create policy "Team liest Aufgaben" on public.team_task for select to authenticated using (public.is_team());
drop policy if exists "Team liest Checklisten" on public.team_check;
create policy "Team liest Checklisten" on public.team_check for select to authenticated using (public.is_team() and deleted_at is null);
drop policy if exists "Team liest Kommentare" on public.team_comment;
create policy "Team liest Kommentare" on public.team_comment for select to authenticated using (public.is_team() and deleted_at is null);

-- ---------- Hilfen (nur intern) ----------
create or replace function public.team_need() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team() then raise exception 'Kein Zugriff.'; end if;
end $$;
create or replace function public.team_me() returns text
language sql stable security definer set search_path = public as $$
  select username from public.profiles where user_id = auth.uid()
$$;
-- Wiederholte Bearbeitungen derselben Sache erscheinen nur einmal in zehn Minuten im Protokoll
create or replace function public.team_log_once(p_action text, p_kind text, p_target text, p_title text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not exists (select 1 from public.team_activity where actor = auth.uid() and action = p_action and target = p_target and created_at > now() - interval '10 minutes') then
    perform public.team_log(p_action, p_kind, p_target, p_title);
  end if;
end $$;
revoke all on function public.team_need(), public.team_me(), public.team_log_once(text, text, text, text) from public, anon, authenticated;

-- ---------- Kategorien ----------
create or replace function public.team_category_add(p_name text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare n text := trim(p_name); c uuid;
begin
  perform public.team_need();
  if n is null or char_length(n) not between 1 and 30 then raise exception 'Der Name braucht 1 bis 30 Zeichen.'; end if;
  select id into c from public.team_category where lower(name) = lower(n);
  if c is null then
    insert into public.team_category (name, created_by) values (n, auth.uid()) returning id into c;
    perform public.team_log('hat eine Kategorie angelegt', 'kategorie', c::text, n);
  end if;
  return jsonb_build_object('ok', true, 'id', c);
end $$;

-- ---------- Aufgaben ----------
create or replace function public.team_task_create(p_title text, p_status text default 'offen', p_assignee uuid default null, p_category uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t public.team_task;
begin
  perform public.team_need();
  if char_length(trim(coalesce(p_title, ''))) not between 1 and 200 then raise exception 'Der Titel braucht 1 bis 200 Zeichen.'; end if;
  if p_assignee is not null and not public.is_team_user(p_assignee) then raise exception 'Die Person gehört nicht zum Team.'; end if;
  insert into public.team_task (title, status, assignee, category, position, done_at, created_by, created_by_name)
  values (trim(p_title), p_status, p_assignee, p_category,
          coalesce((select min(position) from public.team_task where status = p_status and archived_at is null), 1) - 1,
          case when p_status = 'erledigt' then now() end, auth.uid(), public.team_me())
  returning * into t;
  perform public.team_log('hat eine Aufgabe angelegt', 'aufgabe', t.id::text, t.title);
  return jsonb_build_object('ok', true, 'task', to_jsonb(t));
end $$;

-- p_patch: neue Werte. p_base: was die Seite vorher gesehen hat. Hat inzwischen jemand anderes dasselbe Feld
-- geändert, wird nichts gespeichert und die aktuelle Fassung zurückgegeben.
create or replace function public.team_task_update(p_id uuid, p_patch jsonb, p_base jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t public.team_task; n public.team_task; cur jsonb; k text; clash text[] := '{}';
begin
  perform public.team_need();
  select * into t from public.team_task where id = p_id for update;
  if t.id is null then raise exception 'Aufgabe nicht gefunden.'; end if;
  cur := to_jsonb(t);
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('title', 'description', 'assignee', 'priority', 'due', 'category') then raise exception 'Ungültiges Feld.'; end if;
    if (cur -> k) is distinct from (p_base -> k) and (cur -> k) is distinct from (p_patch -> k) then clash := clash || k; end if;
  end loop;
  if cardinality(clash) > 0 then return jsonb_build_object('ok', false, 'conflict', to_jsonb(clash), 'task', cur); end if;
  n := jsonb_populate_record(t, p_patch);
  n.title := trim(n.title);
  if n is not distinct from t then return jsonb_build_object('ok', true, 'task', cur); end if;
  if char_length(coalesce(n.title, '')) not between 1 and 200 then raise exception 'Der Titel braucht 1 bis 200 Zeichen.'; end if;
  if n.assignee is distinct from t.assignee and n.assignee is not null and not public.is_team_user(n.assignee) then raise exception 'Die Person gehört nicht zum Team.'; end if;
  update public.team_task set title = n.title, description = coalesce(n.description, ''), assignee = n.assignee, priority = n.priority,
         due = n.due, category = n.category, edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now()
   where id = p_id returning * into n;
  if n.assignee is distinct from t.assignee then
    perform public.team_log(case when n.assignee is null then 'hat die Zuständigkeit entfernt'
                                 else 'hat ' || coalesce((select username from public.profiles where user_id = n.assignee), '?') || ' zugeteilt' end, 'aufgabe', n.id::text, n.title);
  else
    perform public.team_log_once('hat eine Aufgabe bearbeitet', 'aufgabe', n.id::text, n.title);
  end if;
  return jsonb_build_object('ok', true, 'task', to_jsonb(n));
end $$;

-- Verschieben (Spalte und Reihenfolge). p_from: die Spalte, in der die Seite die Aufgabe gesehen hat.
create or replace function public.team_task_move(p_id uuid, p_from text, p_to text, p_before uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t public.team_task; ids uuid[]; at int;
begin
  perform public.team_need();
  if p_to is null or p_to not in ('offen', 'arbeit', 'erledigt') then raise exception 'Ungültige Spalte.'; end if;
  select * into t from public.team_task where id = p_id for update;
  if t.id is null then raise exception 'Aufgabe nicht gefunden.'; end if;
  if t.archived_at is not null or (t.status is distinct from p_from and t.status <> p_to) then return jsonb_build_object('ok', false, 'task', to_jsonb(t)); end if;
  select coalesce(array_agg(id order by position, created_at), '{}') into ids from public.team_task where status = p_to and archived_at is null and id <> p_id;
  at := array_position(ids, p_before);
  if at is null then ids := ids || p_id; else ids := ids[1:at - 1] || p_id || ids[at:]; end if;
  if t.status <> p_to then
    update public.team_task set status = p_to, done_at = case when p_to = 'erledigt' then now() end,
           edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now() where id = p_id;
    perform public.team_log('hat nach „' || case p_to when 'offen' then 'Offen' when 'arbeit' then 'In Arbeit' else 'Erledigt' end || '“ verschoben', 'aufgabe', t.id::text, t.title);
  end if;
  update public.team_task x set position = o.pos from unnest(ids) with ordinality as o(id, pos) where x.id = o.id and x.position <> o.pos;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_task_archive(p_id uuid, p_archived boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t public.team_task;
begin
  perform public.team_need();
  update public.team_task set archived_at = case when p_archived then now() end, edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now()
   where id = p_id and (archived_at is null) = p_archived returning * into t;
  if t.id is not null then
    perform public.team_log(case when p_archived then 'hat eine Aufgabe archiviert' else 'hat eine Aufgabe zurückgeholt' end, 'aufgabe', t.id::text, t.title);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Checkliste ----------
create or replace function public.team_check_add(p_task uuid, p_body text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.team_need();
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 300 then raise exception 'Ein Punkt braucht 1 bis 300 Zeichen.'; end if;
  insert into public.team_check (task_id, body, created_by, created_by_name) values (p_task, trim(p_body), auth.uid(), public.team_me());
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_check_set(p_id uuid, p_done boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.team_need();
  update public.team_check set done = p_done, done_by = case when p_done then auth.uid() end,
         done_by_name = case when p_done then public.team_me() end, done_at = case when p_done then now() end
   where id = p_id and deleted_at is null and done is distinct from p_done;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_check_edit(p_id uuid, p_body text, p_base text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c public.team_check;
begin
  perform public.team_need();
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 300 then raise exception 'Ein Punkt braucht 1 bis 300 Zeichen.'; end if;
  select * into c from public.team_check where id = p_id and deleted_at is null for update;
  if c.id is null then raise exception 'Der Punkt wurde inzwischen entfernt.'; end if;
  if c.body is distinct from p_base and c.body <> trim(p_body) then return jsonb_build_object('ok', false, 'current', c.body, 'by', c.edited_by_name); end if;
  if c.body <> trim(p_body) then
    update public.team_check set body = trim(p_body), edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now() where id = p_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_check_remove(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.team_need();
  update public.team_check set deleted_at = now(), edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now() where id = p_id and deleted_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Kommentare: schreiben alle, ändern nur die eigene Person, entfernen auch Admins ----------
create or replace function public.team_comment_add(p_task uuid, p_body text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare title text;
begin
  perform public.team_need();
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 4000 then raise exception 'Ein Kommentar braucht 1 bis 4000 Zeichen.'; end if;
  select t.title into title from public.team_task t where t.id = p_task;
  if title is null then raise exception 'Aufgabe nicht gefunden.'; end if;
  insert into public.team_comment (task_id, body, created_by, created_by_name) values (p_task, trim(p_body), auth.uid(), public.team_me());
  perform public.team_log('hat kommentiert', 'aufgabe', p_task::text, title);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_comment_edit(p_id uuid, p_body text, p_base text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c public.team_comment;
begin
  perform public.team_need();
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 4000 then raise exception 'Ein Kommentar braucht 1 bis 4000 Zeichen.'; end if;
  select * into c from public.team_comment where id = p_id and deleted_at is null for update;
  if c.id is null then raise exception 'Kommentar nicht gefunden.'; end if;
  if c.created_by is distinct from auth.uid() then raise exception 'Nur eigene Kommentare lassen sich ändern.'; end if;
  if c.body is distinct from p_base and c.body <> trim(p_body) then return jsonb_build_object('ok', false, 'current', c.body); end if;
  if c.body <> trim(p_body) then
    update public.team_comment set body = trim(p_body), edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now() where id = p_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_comment_remove(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.team_need();
  update public.team_comment set deleted_at = now(), edited_by = auth.uid(), edited_by_name = public.team_me(), edited_at = now()
   where id = p_id and deleted_at is null and (created_by = auth.uid() or public.is_admin());
  if not found then raise exception 'Das ist nicht möglich.'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.team_category_add(text), public.team_task_create(text, text, uuid, uuid), public.team_task_update(uuid, jsonb, jsonb),
  public.team_task_move(uuid, text, text, uuid), public.team_task_archive(uuid, boolean), public.team_check_add(uuid, text), public.team_check_set(uuid, boolean),
  public.team_check_edit(uuid, text, text), public.team_check_remove(uuid), public.team_comment_add(uuid, text), public.team_comment_edit(uuid, text, text),
  public.team_comment_remove(uuid) from public, anon;
grant execute on function public.team_category_add(text), public.team_task_create(text, text, uuid, uuid), public.team_task_update(uuid, jsonb, jsonb),
  public.team_task_move(uuid, text, text, uuid), public.team_task_archive(uuid, boolean), public.team_check_add(uuid, text), public.team_check_set(uuid, boolean),
  public.team_check_edit(uuid, text, text), public.team_check_remove(uuid), public.team_comment_add(uuid, text), public.team_comment_edit(uuid, text, text),
  public.team_comment_remove(uuid) to authenticated;

notify pgrst, 'reload schema';
