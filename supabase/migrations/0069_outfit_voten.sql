-- 0069: Outfits bewerten mit „Nice“ oder „Trash“. Aus den Stimmen entsteht eine Temperatur wie bei mydealz.
-- Jede angemeldete Person hat pro Outfit höchstens eine Stimme (änderbar, zurücknehmbar), nicht beim eigenen Outfit.
-- Alle sehen nur Zahlen (Nice, Trash), nie wer wie gestimmt hat. Nur öffentliche Outfits.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (Probelauf mit rollback ist möglich).

create table if not exists public.outfit_votes (
  user_id   uuid not null references auth.users(id) on delete cascade,
  owner_id  uuid not null references auth.users(id) on delete cascade,
  outfit_id text not null,
  vote      smallint not null check (vote in (1, -1)),
  created_at timestamptz not null default now(),
  primary key (user_id, owner_id, outfit_id)
);
create index if not exists outfit_votes_target_idx on public.outfit_votes (owner_id, outfit_id);
alter table public.outfit_votes enable row level security;
revoke all on public.outfit_votes from anon, authenticated;

-- Stimmen lesen: {up, down, mine}; mine ist 1, -1 oder 0 (0 auch ohne Anmeldung)
create or replace function public.outfit_votes(p_username text, p_id text) returns jsonb
language sql stable security definer set search_path = public as $$
  with t as (
    select p.user_id as owner from public.profiles p
    join public.outfits o on o.user_id = p.user_id and o.id = p_id and not o.deleted and o.vis = 'public'
    where p.username = lower(p_username) and p.banned_at is null
  )
  select case when not exists (select 1 from t) then null else jsonb_build_object(
    'up',   (select count(*) from public.outfit_votes v, t where v.owner_id = t.owner and v.outfit_id = p_id and v.vote = 1),
    'down', (select count(*) from public.outfit_votes v, t where v.owner_id = t.owner and v.outfit_id = p_id and v.vote = -1),
    'mine', coalesce((select v.vote from public.outfit_votes v, t where v.owner_id = t.owner and v.outfit_id = p_id and v.user_id = auth.uid()), 0)
  ) end
$$;
revoke all on function public.outfit_votes(text, text) from public;
grant execute on function public.outfit_votes(text, text) to anon, authenticated;

-- Abstimmen: p_vote = 1 (Nice), -1 (Trash) oder 0 (Stimme zurücknehmen); Antwort wie outfit_votes
create or replace function public.vote_outfit(p_username text, p_id text, p_vote int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); target uuid;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  if p_vote not in (-1, 0, 1) then raise exception 'Ungültige Stimme.'; end if;
  select p.user_id into target from public.profiles p where p.username = lower(p_username) and p.banned_at is null;
  if target is null then raise exception 'Profil nicht gefunden.'; end if;
  if target = me then raise exception 'Das eigene Outfit kannst du nicht bewerten.'; end if;
  if not exists (select 1 from public.outfits o where o.user_id = target and o.id = p_id and not o.deleted and o.vis = 'public') then
    raise exception 'Dieses Outfit ist nicht mehr verfügbar.';
  end if;
  if exists (select 1 from public.blocks b where (b.blocker = me and b.blocked = target) or (b.blocker = target and b.blocked = me)) then
    raise exception 'Das geht gerade nicht.';
  end if;
  if p_vote = 0 then
    delete from public.outfit_votes where user_id = me and owner_id = target and outfit_id = p_id;
  else
    insert into public.outfit_votes (user_id, owner_id, outfit_id, vote) values (me, target, p_id, p_vote)
    on conflict (user_id, owner_id, outfit_id) do update set vote = excluded.vote, created_at = now();
  end if;
  return public.outfit_votes(p_username, p_id);
end $$;
revoke all on function public.vote_outfit(text, text, int) from public, anon;
grant execute on function public.vote_outfit(text, text, int) to authenticated;
notify pgrst, 'reload schema';
