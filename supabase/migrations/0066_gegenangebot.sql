-- 0066: Verkäufer können mit einem Gegenangebot antworten.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0065).
--
--   offer.by_seller    : das Angebot kommt vom Verkäufer. from_user bleibt immer der Käufer, to_user der Verkäufer.
--   send_counter_offer : Verkäufer nennt in einer Kaufanfrage seinen Preis (höchstens Verkaufspreis, höchstens 10 am Tag je Chat)
--   answer_offer       : annehmen und ablehnen darf die andere Seite, zurückziehen wer angeboten hat; annehmen nur, solange das Teil frei ist
--   thread_offer       : liefert zusätzlich „by_seller“ und den Verkaufspreis
--   send_interest      : ein neues Angebot des Käufers beantwortet ein offenes Gegenangebot
--   push / Bot         : Gegenangebote erscheinen als JAWNZ-Bot-Nachricht und als Mitteilung (Art „Angebote“)
--                        Nachrichten zu Teilen, die nicht im Verkauf sind, heißen in der Mitteilung nicht mehr „Neue Kaufanfrage“

alter table public.offer add column if not exists by_seller boolean not null default false;

create or replace function public.send_counter_offer(p_thread uuid, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.thread; l public.listing; cents int; oid uuid;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into t from public.thread where id = p_thread and to_user = me and kind = 'interest' for update;
  if not found then raise exception 'Unterhaltung nicht gefunden.'; end if;
  if public.blocked_pair(me, t.from_user) then raise exception 'Das ist gerade nicht möglich.'; end if;
  select * into l from public.listing where item_id = t.item_id and user_id = me and status = 'active' for update;
  if not found then raise exception 'Das Teil ist gerade reserviert, verkauft oder nicht mehr im Angebot.'; end if;
  perform 1 from public.items where user_id = me and id = t.item_id and not deleted and visibility = 'public' and not mod_hidden and legit_status is distinct from 'frozen';
  if not found then raise exception 'Dieser Eintrag ist nicht mehr verfügbar.'; end if;
  if not exists (select 1 from public.offer where thread_id = t.id and listing_id = l.id) then raise exception 'Es gibt noch kein Angebot, auf das du antworten kannst.'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'Bitte gib deinen Preis ein (mindestens 1 €).'; end if;
  if p_amount * 100 > l.price_cents then raise exception 'Dein Preis darf nicht über dem Verkaufspreis liegen.'; end if;
  cents := round(p_amount * 100);
  -- zweimal hintereinander getippt: nichts Neues
  if exists (select 1 from public.offer where thread_id = t.id and listing_id = l.id and status = 'open' and by_seller and amount_cents = cents) then
    return jsonb_build_object('ok', true);
  end if;
  if (select count(*) from public.offer where thread_id = t.id and by_seller and created_at > now() - interval '1 day') >= 10 then raise exception 'Für heute ist das Limit erreicht.'; end if;
  update public.offer set status = case when by_seller then 'withdrawn' else 'declined' end, decided_at = now() where thread_id = t.id and status = 'open';
  insert into public.offer (thread_id, listing_id, from_user, to_user, amount_cents, currency, by_seller)
  values (t.id, l.id, t.from_user, me, cents, l.currency, true) returning id into oid;
  insert into public.offer_item (offer_id, item_id) values (oid, t.item_id);
  insert into public.message (thread_id, sender, kind, body) values (t.id, me, 'text', 'Gegenangebot: ' || replace(to_char(cents / 100.0, 'FM999990.00'), '.', ',') || ' €.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.answer_offer(p_offer uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); o public.offer; msg text; proposer uuid; word text;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  if p_action not in ('accept', 'decline', 'withdraw') then raise exception 'Ungültige Aktion.'; end if;
  select * into o from public.offer where id = p_offer and me in (from_user, to_user) for update;
  if not found then raise exception 'Angebot nicht gefunden.'; end if;
  if o.status <> 'open' then raise exception 'Das Angebot ist nicht mehr offen.'; end if;
  proposer := case when o.by_seller then o.to_user else o.from_user end;
  word := case when o.by_seller then 'Gegenangebot' else 'Angebot' end;
  if p_action = 'withdraw' then
    if me <> proposer then
      if o.by_seller then raise exception 'Nur der Verkäufer kann zurückziehen.'; end if;
      raise exception 'Nur der Käufer kann zurückziehen.';
    end if;
    update public.offer set status = 'withdrawn', decided_at = now() where id = o.id;
    msg := word || ' zurückgezogen.';
  else
    if me = proposer then
      if o.by_seller then raise exception 'Nur der Käufer kann antworten.'; end if;
      raise exception 'Nur der Verkäufer kann antworten.';
    end if;
    if p_action = 'accept' then
      update public.listing set status = 'reserved', updated_at = now() where id = o.listing_id and status = 'active';
      if not found then raise exception 'Das Teil ist gerade reserviert, verkauft oder nicht mehr im Angebot.'; end if;
      msg := word || ' angenommen. Die Bezahlung läuft direkt zwischen euch.';
    else
      msg := word || ' abgelehnt.';
    end if;
    update public.offer set status = case p_action when 'accept' then 'accepted' else 'declined' end, decided_at = now() where id = o.id;
  end if;
  insert into public.message (thread_id, sender, kind, body) values (o.thread_id, me, 'text', msg);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.thread_offer(p_thread uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.thread; o public.offer; ls text; price int;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into t from public.thread where id = p_thread and me in (from_user, to_user);
  if not found then raise exception 'Unterhaltung nicht gefunden.'; end if;
  select * into o from public.offer where thread_id = t.id order by created_at desc limit 1;
  if not found then return null; end if;
  select status, price_cents into ls, price from public.listing where id = o.listing_id;
  return jsonb_build_object('id', o.id, 'status', o.status, 'amount', round(o.amount_cents / 100.0, 2),
    'buyer', o.from_user = me, 'seller', o.to_user = me, 'item_id', t.item_id, 'listing', ls,
    'by_seller', o.by_seller, 'price', round(price / 100.0, 2),
    'confirmed', o.confirmed_at is not null,
    'reviewed', exists (select 1 from public.review r where r.offer_id = o.id and r.reviewer = me));
end $$;

create or replace function public.send_interest(p_to text, p_kind text, p_record_id text, p_message text default null, p_ref_item text default null, p_amount numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); target public.profiles; ref_ok text; tid uuid; oid uuid; lst public.listing; cents int;
  msg text := nullif(left(trim(coalesce(p_message, '')), 200), '');
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  if p_kind <> 'interest' then raise exception 'Ungültige Anfrage.'; end if;
  select * into target from public.profiles where username = lower(p_to);
  if not found then raise exception 'Profil nicht gefunden.'; end if;
  if target.user_id = me then raise exception 'Das bist du selbst.'; end if;
  if exists (select 1 from public.blocks where blocker = me and blocked = target.user_id) then raise exception 'Du hast diese Person gesperrt.'; end if;
  if exists (select 1 from public.blocks where blocker = target.user_id and blocked = me) then raise exception 'Das ist gerade nicht möglich.'; end if;
  perform 1 from public.items where user_id = target.user_id and id = p_record_id and not deleted and visibility = 'public';
  if not found then raise exception 'Dieser Eintrag ist nicht mehr verfügbar.'; end if;
  -- Teil im Verkauf: Angebot Pflicht, 75 % bis 100 % des Preises
  select * into lst from public.listing where item_id = p_record_id and user_id = target.user_id and status = 'active';
  if found then
    if p_amount is null then raise exception 'Bitte gib dein Angebot ein.'; end if;
    cents := round(p_amount * 100);
    if cents > lst.price_cents then raise exception 'Das Angebot darf nicht über dem Preis liegen.'; end if;
    if cents < ceil(lst.price_cents * 0.75) then
      raise exception 'Dein Angebot darf höchstens 25 %% unter dem Preis liegen (mindestens % €).', to_char(ceil(lst.price_cents * 0.75) / 100.0, 'FM999990.00');
    end if;
  end if;
  if (select count(*) from public.message m join public.thread t on t.id = m.thread_id
      where t.from_user = me and m.kind = 'request' and m.created_at > now() - interval '1 day') >= 30 then
    raise exception 'Für heute ist das Limit erreicht.';
  end if;
  if p_ref_item is not null then
    select id into ref_ok from public.items where user_id = me and id = p_ref_item and not deleted and visibility = 'public';
  end if;
  insert into public.thread (from_user, to_user, kind, item_id, ref_item)
  values (me, target.user_id, p_kind, p_record_id, ref_ok)
  on conflict (from_user, to_user, kind, item_id) do update set ref_item = excluded.ref_item, created_at = now()
  returning id into tid;
  update public.message set body = coalesce(msg, ''), created_at = now(), read_at = null where thread_id = tid and kind = 'request';
  if not found then
    insert into public.message (thread_id, sender, kind, body) values (tid, me, 'request', coalesce(msg, ''));
  end if;
  if lst.id is not null then
    -- ein neues Angebot des Käufers beantwortet ein offenes Gegenangebot (und überschreibt es nie)
    update public.offer set status = 'declined', decided_at = now() where thread_id = tid and status = 'open' and by_seller;
    select id into oid from public.offer where thread_id = tid and listing_id = lst.id and status = 'open';
    if oid is null then
      insert into public.offer (thread_id, listing_id, from_user, to_user, amount_cents, currency)
      values (tid, lst.id, me, target.user_id, cents, lst.currency) returning id into oid;
      insert into public.offer_item (offer_id, item_id) values (oid, p_record_id);
    else
      update public.offer set amount_cents = cents where id = oid;
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Auch die Gegenangebote schreibt der JAWNZ Bot
create or replace function public.is_system_text(b text) returns boolean
language sql immutable as $$
  select b in ('Angebot zurückgezogen.', 'Angebot abgelehnt.', 'Die Reservierung wurde aufgehoben.')
      or b like 'Angebot angenommen.%' or b like 'Als verkauft markiert.%' or b like 'Erhalt bestätigt.%'
      or b in ('Gegenangebot zurückgezogen.', 'Gegenangebot abgelehnt.') or b like 'Gegenangebot angenommen.%' or b like 'Gegenangebot: %'
      or b like 'Bewertung abgegeben: %' or b like 'Verkauft. Das Teil ist jetzt im Kleiderschrank%'
$$;

create or replace function public.push_on_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t public.thread; rcpt uuid; sname text; iname text; k text; ttl text; bd text; lnk text := 'messages';
  b text := coalesce(new.body, '');
begin
  begin
    select * into t from public.thread where id = new.thread_id;
    if t.id is null then return null; end if;
    rcpt := case when new.sender = t.from_user then t.to_user else t.from_user end;
    if rcpt is null or rcpt = new.sender then return null; end if;
    select username into sname from public.profiles where user_id = new.sender;
    sname := coalesce(sname, 'Jemand');
    -- Name des Teils, um das es geht (gehört dem Empfänger der Anfrage)
    select name into iname from public.items where user_id = t.to_user and id = t.item_id;
    iname := coalesce(nullif(iname, ''), 'dein Teil');
    if t.kind = 'team' then
      if new.kind = 'request' then return null; end if;
      k := 'team'; ttl := 'JAWNZ'; bd := b;
    elsif new.kind = 'request' then
      if exists (select 1 from public.listing where user_id = t.to_user and item_id = t.item_id and status = 'active') then
        k := 'requests'; ttl := 'Neue Kaufanfrage'; bd := '@' || sname || ' interessiert sich für „' || iname || '“.';
      else -- Teil nicht im Verkauf: das ist nur eine Nachricht dazu
        k := 'messages'; ttl := '@' || sname; bd := 'Zu „' || iname || '“' || case when b <> '' then ': ' || b else '' end;
      end if;
    elsif new.kind = 'system' and b like 'Gegenangebot: %' then
      k := 'offers'; ttl := 'Neues Gegenangebot'; bd := '@' || sname || ' bietet dir „' || iname || '“ für ' || rtrim(substr(b, 15), '.') || ' an.';
    elsif new.kind = 'system' and b like 'Gegenangebot angenommen%' then
      k := 'offers'; ttl := 'Gegenangebot angenommen'; bd := '@' || sname || ' hat dein Gegenangebot für „' || iname || '“ angenommen.';
    elsif new.kind = 'system' and b like 'Gegenangebot abgelehnt%' then
      k := 'offers'; ttl := 'Gegenangebot abgelehnt'; bd := '@' || sname || ' hat dein Gegenangebot für „' || iname || '“ abgelehnt.';
    elsif new.kind = 'system' and b like 'Gegenangebot zurückgezogen%' then
      k := 'offers'; ttl := 'Gegenangebot zurückgezogen'; bd := '@' || sname || ' hat das Gegenangebot für „' || iname || '“ zurückgezogen.';
    elsif b like 'Angebot angenommen%' then
      k := 'offers'; ttl := 'Angebot angenommen'; bd := '@' || sname || ' hat dein Angebot für „' || iname || '“ angenommen.';
    elsif b like 'Angebot abgelehnt%' then
      k := 'offers'; ttl := 'Angebot abgelehnt'; bd := '@' || sname || ' hat dein Angebot für „' || iname || '“ abgelehnt.';
    elsif b like 'Angebot zurückgezogen%' then
      k := 'offers'; ttl := 'Angebot zurückgezogen'; bd := '@' || sname || ' hat das Angebot für „' || iname || '“ zurückgezogen.';
    elsif b like 'Als verkauft markiert%' then
      k := 'orders'; ttl := 'Als verkauft markiert'; bd := 'Bestätige den Erhalt von „' || iname || '“, sobald es bei dir ist.';
    elsif b like 'Erhalt bestätigt%' then
      k := 'orders'; ttl := 'Erhalt bestätigt'; bd := '@' || sname || ' hat den Erhalt von „' || iname || '“ bestätigt. Ihr könnt euch jetzt bewerten.';
    elsif b like 'Die Reservierung wurde aufgehoben%' then
      k := 'orders'; ttl := 'Reservierung aufgehoben'; bd := '@' || sname || ' hat die Reservierung von „' || iname || '“ aufgehoben.';
    elsif b like 'Bewertung abgegeben%' then
      k := 'reviews'; ttl := 'Neue Bewertung'; bd := '@' || sname || ' hat dich bewertet. ' || substr(b, 22);
    else
      k := 'messages'; ttl := '@' || sname; bd := case when b <> '' then b when new.image_path is not null then 'Foto' else 'Neue Nachricht' end;
    end if;
    perform public.push_enqueue(rcpt, k, ttl, bd, lnk);
  exception when others then null; -- Mitteilungen dürfen das Senden nie verhindern
  end;
  return null;
end $$;

revoke all on function public.send_counter_offer(uuid, numeric), public.answer_offer(uuid, text), public.thread_offer(uuid),
  public.send_interest(text, text, text, text, text, numeric) from public, anon;
grant execute on function public.send_counter_offer(uuid, numeric), public.answer_offer(uuid, text), public.thread_offer(uuid),
  public.send_interest(text, text, text, text, text, numeric) to authenticated;
revoke all on function public.push_on_message() from public, anon, authenticated;
notify pgrst, 'reload schema';
