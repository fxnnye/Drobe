-- 0068: Likes (Merken) sieht jeder als Zahl, Aufrufe sieht nur der Besitzer.
-- Likes: Zahl der Merker eines öffentlichen Teils, ohne Namen. Auch ohne Anmeldung lesbar.
-- Aufrufe: zählt, wie oft ein Teil angesehen wurde. Nur angemeldete Besucher, nie der Besitzer selbst,
-- pro Besucher, Teil und Tag höchstens einmal (die Sperre liefert die Tabelle events aus 0017).
-- Die Zahl steht in einem eigenen Zähler, damit sie nicht schrumpft, wenn events nach 12 Monaten aufräumt.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (Probelauf mit rollback ist möglich).

create table if not exists public.item_view_totals (
  owner_id uuid not null references auth.users(id) on delete cascade,
  item_id  text not null,
  views    bigint not null default 0,
  primary key (owner_id, item_id)
);
alter table public.item_view_totals enable row level security;
revoke all on public.item_view_totals from anon, authenticated;

-- bisherige Aufrufe aus events übernehmen (nur beim ersten Mal)
insert into public.item_view_totals (owner_id, item_id, views)
select owner_id, target_id, count(*) from public.events where kind = 'view_item' group by owner_id, target_id
on conflict do nothing;

-- Ansehen mitschreiben wie bisher; ein neuer Tageseintrag zählt zusätzlich im Zähler
create or replace function public.log_view(p_username text, p_kind text, p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); target uuid; n int;
begin
  if me is null or p_kind not in ('item', 'outfit') then return; end if;
  select user_id into target from public.profiles where username = lower(p_username);
  if target is null or target = me then return; end if;
  if p_kind = 'item' and not exists (select 1 from public.items i where i.user_id = target and i.id = p_id and not i.deleted and i.visibility = 'public') then return; end if;
  if p_kind = 'outfit' and not exists (select 1 from public.outfits o where o.user_id = target and o.id = p_id and not o.deleted and o.vis = 'public') then return; end if;
  insert into public.events (user_id, kind, owner_id, target_id) values (me, 'view_' || p_kind, target, p_id) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 and p_kind = 'item' then
    insert into public.item_view_totals (owner_id, item_id, views) values (target, p_id, 1)
    on conflict (owner_id, item_id) do update set views = public.item_view_totals.views + 1;
  end if;
  if random() < 0.01 then delete from public.events where created_at < now() - interval '12 months'; end if;
end $$;

-- Likes für viele Teile auf einmal: Schlüssel "benutzername/teil-id", Antwort {"benutzername/teil-id": Zahl}
-- Nur öffentliche, nicht gesperrte Teile; Teile ohne Likes fehlen in der Antwort. Höchstens 80 Schlüssel.
create or replace function public.item_like_counts(p_keys text[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(k.key, k.n), '{}'::jsonb) from (
    select p.username || '/' || i.id as key, count(*)::int as n
    from unnest(p_keys[1:80]) as u(key)
    join public.profiles p on p.username = lower(split_part(u.key, '/', 1)) and p.banned_at is null
    join public.items i on i.user_id = p.user_id and i.id = substr(u.key, length(split_part(u.key, '/', 1)) + 2)
      and not i.deleted and i.visibility = 'public' and not i.mod_hidden
    join public.saves s on s.owner_id = i.user_id and s.item_id = i.id
    group by p.username, i.id
  ) k
$$;
revoke all on function public.item_like_counts(text[]) from public;
grant execute on function public.item_like_counts(text[]) to anon, authenticated;

-- Aufrufe: nur für den Besitzer, nur für sein eigenes Teil. Andere bekommen null.
create or replace function public.item_views(p_id text) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce((select v.views from public.item_view_totals v where v.owner_id = auth.uid() and v.item_id = p_id), 0)
  where auth.uid() is not null and exists (select 1 from public.items i where i.user_id = auth.uid() and i.id = p_id)
$$;
revoke all on function public.item_views(text) from public, anon;
grant execute on function public.item_views(text) to authenticated;
notify pgrst, 'reload schema';
