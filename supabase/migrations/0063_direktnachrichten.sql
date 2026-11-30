-- Direktchats: eine Unterhaltung je Nutzerpaar, unabhängig davon, wer sie zuerst öffnet.
alter table public.thread drop constraint thread_kind_check;
alter table public.thread add constraint thread_kind_check check (kind in ('interest', 'have', 'team', 'direct'));

create or replace function public.open_direct_chat(p_username text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  target uuid;
  first_user uuid;
  second_user uuid;
  tid uuid;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select user_id into target from public.profiles where username = lower(trim(p_username));
  if target is null then raise exception 'Profil nicht gefunden.'; end if;
  if target = me then raise exception 'Das bist du selbst.'; end if;
  if exists (
    select 1 from public.blocks
    where (blocker = me and blocked = target) or (blocker = target and blocked = me)
  ) then raise exception 'Das ist gerade nicht möglich.'; end if;

  first_user := least(me, target);
  second_user := greatest(me, target);
  insert into public.thread (from_user, to_user, kind, item_id)
  values (first_user, second_user, 'direct', 'direct')
  on conflict (from_user, to_user, kind, item_id) do nothing
  returning id into tid;
  if tid is null then
    select id into tid from public.thread
    where from_user = first_user and to_user = second_user and kind = 'direct' and item_id = 'direct';
  end if;
  return tid;
end $$;
revoke all on function public.open_direct_chat(text) from public, anon;
grant execute on function public.open_direct_chat(text) to authenticated;

create or replace function public.my_threads() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x.j order by x.last_at desc), '[]'::jsonb)
  from (
    select lm.created_at as last_at, jsonb_build_object(
      'id', t.id, 'other', p.username, 'mine', t.from_user = auth.uid(), 'kind', t.kind,
      'record_name', case t.kind when 'interest' then (select it.name from public.items it where it.user_id = t.to_user and it.id = t.item_id) end,
      'record_id', case when t.kind = 'direct' then null else t.item_id end,
      'record_brand', case t.kind when 'interest' then (select it.brand from public.items it where it.user_id = t.to_user and it.id = t.item_id) end,
      'record_path', case t.kind when 'interest' then t.to_user::text || '/items-' || t.item_id end,
      'ref_name', (select it.name from public.items it where it.user_id = t.from_user and it.id = t.ref_item),
      'last_text', coalesce(nullif(lm.body, ''), case when lm.image_path is not null then 'Foto' end),
      'last_mine', lm.sender = auth.uid(), 'last_at', lm.created_at,
      'unread', exists (select 1 from public.message x where x.thread_id = t.id and x.sender <> auth.uid() and x.read_at is null)
    ) as j
    from public.thread t
    join public.profiles p on p.user_id = case when t.from_user = auth.uid() then t.to_user else t.from_user end
    join lateral (select * from public.message x where x.thread_id = t.id order by x.created_at desc limit 1) lm on true
    where auth.uid() in (t.from_user, t.to_user)
    order by lm.created_at desc limit 100
  ) x
$$;

notify pgrst, 'reload schema';
