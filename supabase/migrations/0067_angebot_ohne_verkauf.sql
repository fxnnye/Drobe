-- 0067: Der Verkäufer kann in jeder Kaufanfrage ein Angebot machen, auch wenn das Teil nur „Öffentlich“ ist
-- und der Käufer nur eine Nachricht geschrieben hat. Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0066).
--
--   send_counter_offer : braucht kein Angebot des Käufers und keinen Verkaufseintrag mehr. Steht das Teil zum Verkauf,
--                        gilt weiter „höchstens der Verkaufspreis“, sonst höchstens 100.000 €.
--   answer_offer       : nimmt der Käufer ein Angebot zu einem Teil ohne Verkaufseintrag an, entsteht jetzt der Eintrag
--                        (reserviert, zum vereinbarten Preis). Beim Verkäufer wird das Teil dabei auf „Zum Verkauf“ gesetzt,
--                        damit sein Gerät es beim nächsten Abgleich nicht wieder löscht.
--   thread_offer       : liefert auch ohne Angebot etwas an den Verkäufer einer Kaufanfrage („none“), und „can_offer“,
--                        ob er gerade ein Angebot machen kann.

create or replace function public.send_counter_offer(p_thread uuid, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.thread; l public.listing; cents int; oid uuid;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into t from public.thread where id = p_thread and to_user = me and kind = 'interest' for update;
  if not found then raise exception 'Unterhaltung nicht gefunden.'; end if;
  if public.blocked_pair(me, t.from_user) then raise exception 'Das ist gerade nicht möglich.'; end if;
  select * into l from public.listing where item_id = t.item_id and user_id = me for update;
  if l.id is not null and l.status <> 'active' then raise exception 'Das Teil ist gerade reserviert, verkauft oder nicht mehr im Angebot.'; end if;
  perform 1 from public.items where user_id = me and id = t.item_id and not deleted and visibility = 'public' and not mod_hidden and legit_status is distinct from 'frozen';
  if not found then raise exception 'Dieser Eintrag ist nicht mehr verfügbar.'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'Bitte gib deinen Preis ein (mindestens 1 €).'; end if;
  if l.id is not null and p_amount * 100 > l.price_cents then raise exception 'Dein Preis darf nicht über dem Verkaufspreis liegen.'; end if;
  if p_amount > 100000 then raise exception 'Der Preis darf höchstens 100.000 € sein.'; end if;
  cents := round(p_amount * 100);
  -- zweimal hintereinander getippt: nichts Neues
  if exists (select 1 from public.offer where thread_id = t.id and listing_id is not distinct from l.id and status = 'open' and by_seller and amount_cents = cents) then
    return jsonb_build_object('ok', true);
  end if;
  if (select count(*) from public.offer where thread_id = t.id and by_seller and created_at > now() - interval '1 day') >= 10 then raise exception 'Für heute ist das Limit erreicht.'; end if;
  update public.offer set status = case when by_seller then 'withdrawn' else 'declined' end, decided_at = now() where thread_id = t.id and status = 'open';
  insert into public.offer (thread_id, listing_id, from_user, to_user, amount_cents, currency, by_seller)
  values (t.id, l.id, t.from_user, me, cents, 'EUR', true) returning id into oid;
  insert into public.offer_item (offer_id, item_id) values (oid, t.item_id);
  insert into public.message (thread_id, sender, kind, body) values (t.id, me, 'text', 'Gegenangebot: ' || replace(to_char(cents / 100.0, 'FM999990.00'), '.', ',') || ' €.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.answer_offer(p_offer uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); o public.offer; t public.thread; l public.listing; msg text; proposer uuid; word text;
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
      if o.listing_id is not null then
        update public.listing set status = 'reserved', updated_at = now() where id = o.listing_id and status = 'active';
        if not found then raise exception 'Das Teil ist gerade reserviert, verkauft oder nicht mehr im Angebot.'; end if;
      else
        -- Angebot zu einem Teil, das nicht zum Verkauf stand: jetzt entsteht der Verkaufseintrag, gleich reserviert
        select * into t from public.thread where id = o.thread_id;
        select * into l from public.listing where item_id = t.item_id and user_id = o.to_user for update;
        if l.id is not null then
          if l.status <> 'active' then raise exception 'Das Teil ist gerade reserviert, verkauft oder nicht mehr im Angebot.'; end if;
          update public.listing set status = 'reserved', updated_at = now() where id = l.id;
        else
          perform 1 from public.items where user_id = o.to_user and id = t.item_id and not deleted and visibility = 'public' and not mod_hidden;
          if not found then raise exception 'Dieser Eintrag ist nicht mehr verfügbar.'; end if;
          insert into public.listing (item_id, user_id, price_cents, currency, status)
          values (t.item_id, o.to_user, o.amount_cents, o.currency, 'reserved') returning * into l;
          -- beim Verkäufer ebenfalls „Zum Verkauf“ mit diesem Preis, sonst löscht sein Gerät den Eintrag beim nächsten Abgleich
          update public.items
             set data = data || jsonb_build_object('vis', 'sale', 'price', round(o.amount_cents / 100.0, 2), 'updated', (extract(epoch from clock_timestamp()) * 1000)::bigint),
                 updated_at = now()
           where user_id = o.to_user and id = t.item_id and data <> '{}'::jsonb;
        end if;
        update public.offer set listing_id = l.id where id = o.id;
      end if;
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
declare me uuid := auth.uid(); t public.thread; o public.offer; ls text; price int; can boolean;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into t from public.thread where id = p_thread and me in (from_user, to_user);
  if not found then raise exception 'Unterhaltung nicht gefunden.'; end if;
  select * into o from public.offer where thread_id = t.id order by created_at desc limit 1;
  if o.id is null then
    ls := null;
  else
    select status, price_cents into ls, price from public.listing where id = o.listing_id;
  end if;
  -- Der Verkäufer einer Kaufanfrage kann ein Angebot machen, solange das Teil frei und öffentlich ist (auch ohne Verkaufseintrag)
  can := me = t.to_user and t.kind = 'interest'
     and exists (select 1 from public.items i where i.user_id = t.to_user and i.id = t.item_id and not i.deleted and i.visibility = 'public' and not i.mod_hidden)
     and not exists (select 1 from public.listing l where l.item_id = t.item_id and l.user_id = t.to_user and l.status <> 'active');
  if o.id is null then
    if not can then return null; end if;
    select price_cents into price from public.listing where item_id = t.item_id and user_id = t.to_user;
    return jsonb_build_object('none', true, 'seller', true, 'buyer', false, 'item_id', t.item_id, 'can_offer', true,
      'price', case when price is null then null else round(price / 100.0, 2) end);
  end if;
  if o.listing_id is null then
    select price_cents into price from public.listing where item_id = t.item_id and user_id = t.to_user and status = 'active';
  end if;
  return jsonb_build_object('id', o.id, 'status', o.status, 'amount', round(o.amount_cents / 100.0, 2),
    'buyer', o.from_user = me, 'seller', o.to_user = me, 'item_id', t.item_id, 'listing', ls,
    'by_seller', o.by_seller, 'price', case when price is null then null else round(price / 100.0, 2) end,
    'can_offer', can,
    'confirmed', o.confirmed_at is not null,
    'reviewed', exists (select 1 from public.review r where r.offer_id = o.id and r.reviewer = me));
end $$;

revoke all on function public.send_counter_offer(uuid, numeric), public.answer_offer(uuid, text), public.thread_offer(uuid) from public, anon;
grant execute on function public.send_counter_offer(uuid, numeric), public.answer_offer(uuid, text), public.thread_offer(uuid) to authenticated;
notify pgrst, 'reload schema';
