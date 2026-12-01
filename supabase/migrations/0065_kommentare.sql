-- 0065: Kommentare unter Teilen.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0059; setzt Rollen aus 0027 voraus).
--
--   item_comment        : die Kommentare, nur über Funktionen erreichbar
--   item_comments       : Kommentare eines Teils lesen (öffentliche Teile für alle, eigene Teile immer)
--   add_item_comment    : schreiben (höchstens 5 je Minute und 100 je Tag, nur unter öffentlichen Teilen)
--   delete_item_comment : löschen darf, wer ihn geschrieben hat, wem das Teil gehört, und ein Admin
--   report_comment      : melden (landet wie jede Meldung in der Verwaltung)
--   Gesperrte Personen: Wer blockiert ist (in eine der beiden Richtungen), sieht und schreibt dort nichts.
--   Mitteilungen        : neue Art „comments“ (Besitzer des Teils; bei „@name …“ auch die angesprochene Person)

create table if not exists public.item_comment (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null references auth.users(id) on delete cascade,
  item_id    text not null,
  author     uuid not null references auth.users(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists item_comment_item_idx on public.item_comment (owner, item_id, created_at);
create index if not exists item_comment_author_idx on public.item_comment (author, created_at);
alter table public.item_comment enable row level security;
revoke all on public.item_comment from anon, authenticated;

-- Gibt es zwischen zwei Personen eine Sperre (egal in welche Richtung)?
create or replace function public.blocked_pair(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a))
$$;
revoke all on function public.blocked_pair(uuid, uuid) from public, anon, authenticated;

-- Die neuesten 100 Kommentare eines Teils, älteste zuerst. null: Teil gibt es für mich nicht.
create or replace function public.item_comments(p_username text, p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); o uuid; pub boolean; adm boolean;
begin
  select user_id into o from public.profiles where username = lower(p_username);
  if o is null then return null; end if;
  pub := exists (select 1 from public.items where user_id = o and id = p_id and not deleted and visibility = 'public' and not mod_hidden);
  if not pub and (me is distinct from o or not exists (select 1 from public.items where user_id = o and id = p_id and not deleted)) then
    return null;
  end if;
  if me is not null and me <> o and public.blocked_pair(me, o) then return null; end if;
  adm := me is not null and public.is_admin();
  return (
    with visible as (
      select c.id, c.body, c.created_at, c.author, p.username
      from public.item_comment c
      join public.profiles p on p.user_id = c.author
      where c.owner = o and c.item_id = p_id and p.banned_at is null
        and not public.blocked_pair(c.author, o)
        and (me is null or not public.blocked_pair(c.author, me))
    ), newest as (select * from visible order by created_at desc limit 100)
    select jsonb_build_object(
      'open', pub,
      'total', (select count(*) from visible),
      'list', coalesce((select jsonb_agg(jsonb_build_object(
          'id', n.id, 'user', n.username, 'body', n.body, 'at', n.created_at,
          'mine', coalesce(n.author = me, false),
          'can_delete', coalesce(n.author = me or o = me or adm, false)
        ) order by n.created_at) from newest n), '[]'::jsonb))
  );
end $$;

create or replace function public.add_item_comment(p_username text, p_id text, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); o uuid; txt text := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  if not exists (select 1 from public.profiles where user_id = me and banned_at is null) then raise exception 'Das ist gerade nicht möglich.'; end if;
  if txt = '' then raise exception 'Bitte schreib etwas.'; end if;
  if char_length(txt) > 500 then raise exception 'Höchstens 500 Zeichen.'; end if;
  select user_id into o from public.profiles where username = lower(p_username);
  if o is null or not exists (select 1 from public.items where user_id = o and id = p_id and not deleted and visibility = 'public' and not mod_hidden) then
    raise exception 'Dieses Teil ist nicht mehr verfügbar.';
  end if;
  if o <> me and public.blocked_pair(me, o) then raise exception 'Das ist gerade nicht möglich.'; end if;
  perform pg_advisory_xact_lock(hashtext('comment:' || me::text)); -- gleichzeitige Aufrufe zählen nacheinander
  -- zweimal hintereinander getippt: nur einmal speichern
  if exists (select 1 from public.item_comment where author = me and owner = o and item_id = p_id and body = txt and created_at > now() - interval '2 minutes') then
    return public.item_comments(p_username, p_id);
  end if;
  if (select count(*) from public.item_comment where author = me and created_at > now() - interval '1 minute') >= 5
     or (select count(*) from public.item_comment where author = me and created_at > now() - interval '1 day') >= 100 then
    raise exception 'Das waren viele Kommentare. Bitte warte kurz.';
  end if;
  insert into public.item_comment (owner, item_id, author, body) values (o, p_id, me, txt);
  return public.item_comments(p_username, p_id);
end $$;

create or replace function public.delete_item_comment(p_comment uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c public.item_comment;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into c from public.item_comment where id = p_comment;
  if not found then return jsonb_build_object('ok', true); end if;
  if me <> c.author and me <> c.owner then
    if not public.is_admin() then raise exception 'Kein Zugriff.'; end if;
    insert into public.admin_log (admin_id, action, target, detail)
    values (me, 'entfernen', (select username from public.profiles where user_id = c.author), 'Kommentar · ' || left(c.body, 280));
  end if;
  delete from public.item_comment where id = c.id;
  return jsonb_build_object('ok', true);
end $$;

-- Melden: gleiche Gründe und gleiche Tagesgrenze wie report_user; die Notiz nennt Teil und Wortlaut
create or replace function public.report_comment(p_comment uuid, p_reason text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c public.item_comment; oname text;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into c from public.item_comment where id = p_comment;
  if not found then raise exception 'Diesen Kommentar gibt es nicht mehr.'; end if;
  if c.author = me then raise exception 'Das bist du selbst.'; end if;
  if (select count(*) from public.reports where reporter = me and created_at > now() - interval '1 day') >= 20 then raise exception 'Für heute ist das Limit erreicht.'; end if;
  select username into oname from public.profiles where user_id = c.owner;
  insert into public.reports (reporter, target_user, record_id, reason, note)
  values (me, c.author, null, p_reason,
    left('Kommentar unter jawnz.de/#/i/' || coalesce(oname, '?') || '/' || c.item_id || ': „' || left(c.body, 150) || '“'
         || coalesce(' · ' || nullif(btrim(coalesce(p_note, '')), ''), ''), 300));
  return jsonb_build_object('ok', true);
end $$;

-- Mitteilung bei einem neuen Kommentar
create or replace function public.push_on_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare aname text; oname text; iname text; lnk text; asked text; target uuid;
begin
  begin
    select username into aname from public.profiles where user_id = new.author;
    select username into oname from public.profiles where user_id = new.owner;
    select nullif(name, '') into iname from public.items where user_id = new.owner and id = new.item_id;
    lnk := '#/i/' || coalesce(oname, '') || '/' || new.item_id;
    if new.author <> new.owner then
      perform public.push_enqueue(new.owner, 'comments', 'Neuer Kommentar',
        '@' || coalesce(aname, 'Jemand') || ' zu „' || coalesce(iname, 'deinem Teil') || '“: ' || new.body, lnk);
    end if;
    -- „@name …“ ist eine Antwort; nur an Leute, die unter diesem Teil schon geschrieben haben
    asked := lower(substring(new.body from '^@([A-Za-z0-9._-]{3,20})'));
    if asked is not null then
      select p.user_id into target from public.profiles p
      where p.username = asked
        and exists (select 1 from public.item_comment c where c.owner = new.owner and c.item_id = new.item_id and c.author = p.user_id);
      if target is not null and target <> new.author and target <> new.owner and not public.blocked_pair(target, new.author) then
        perform public.push_enqueue(target, 'comments', 'Neue Antwort', '@' || coalesce(aname, 'Jemand') || ': ' || new.body, lnk);
      end if;
    end if;
  exception when others then null; -- eine fehlende Mitteilung darf nie das Schreiben verhindern
  end;
  return null;
end $$;
revoke all on function public.push_on_comment() from public, anon, authenticated;
drop trigger if exists push_comment on public.item_comment;
create trigger push_comment after insert on public.item_comment for each row execute function public.push_on_comment();

-- Einstellungen der Mitteilungen um „comments“ ergänzen
create or replace function public.push_prefs_get() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p jsonb;
begin
  if auth.uid() is null then raise exception 'Bitte melde dich an.'; end if;
  select prefs into p from public.push_pref where user_id = auth.uid();
  return jsonb_build_object(
    'messages', coalesce((p ->> 'messages')::boolean, true), 'requests', coalesce((p ->> 'requests')::boolean, true),
    'offers',   coalesce((p ->> 'offers')::boolean, true),   'orders',   coalesce((p ->> 'orders')::boolean, true),
    'reviews',  coalesce((p ->> 'reviews')::boolean, true),  'follows',  coalesce((p ->> 'follows')::boolean, true),
    'comments', coalesce((p ->> 'comments')::boolean, true), 'team',     coalesce((p ->> 'team')::boolean, true));
end $$;

create or replace function public.push_prefs_set(p_kind text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Bitte melde dich an.'; end if;
  if p_kind not in ('messages', 'requests', 'offers', 'orders', 'reviews', 'follows', 'comments', 'team') then raise exception 'Ungültige Art.'; end if;
  insert into public.push_pref (user_id, prefs) values (auth.uid(), jsonb_build_object(p_kind, coalesce(p_on, true)))
  on conflict (user_id) do update set prefs = public.push_pref.prefs || jsonb_build_object(p_kind, coalesce(p_on, true));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.item_comments(text, text), public.add_item_comment(text, text, text), public.delete_item_comment(uuid),
  public.report_comment(uuid, text, text), public.push_prefs_get(), public.push_prefs_set(text, boolean) from public, anon;
grant execute on function public.item_comments(text, text) to anon, authenticated;
grant execute on function public.add_item_comment(text, text, text), public.delete_item_comment(uuid),
  public.report_comment(uuid, text, text), public.push_prefs_get(), public.push_prefs_set(text, boolean) to authenticated;
notify pgrst, 'reload schema';
