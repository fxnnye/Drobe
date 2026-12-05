-- 0071: Team-Seite, Fundament: wer zum Team gehört, feste Personenfarben und das Protokoll "wer hat was gemacht".
-- Zum Team gehören alle Admins (außer ausdrücklich herausgenommenen) und einzeln hinzugefügte Personen.
-- Lesen dürfen die Tabellen nur Teammitglieder (RLS), geschrieben wird nur über die Funktionen hier.
-- Bestehende Tabellen und Funktionen bleiben unverändert. Die tägliche Sicherung nimmt neue Tabellen selbst mit.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.

create table if not exists public.team_person (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  color      text not null check (color in ('rot', 'orange', 'gelb', 'gruen', 'tuerkis', 'blau', 'indigo', 'lila', 'pink', 'braun')),
  access     boolean, -- null: nach Rolle (Admins ja), true: hinzugefügt, false: herausgenommen
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users(id) on delete set null
);

create table if not exists public.team_activity (
  id         bigint generated always as identity primary key,
  actor      uuid references auth.users(id) on delete set null,
  actor_name text,           -- bleibt lesbar, wenn das Konto gelöscht wird
  action     text not null check (char_length(action) <= 80),
  kind       text not null check (char_length(kind) <= 20),
  target     text check (char_length(target) <= 80),
  title      text check (char_length(title) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists team_activity_time on public.team_activity (created_at desc);

-- Gehört diese Person zum Team? (nur intern; gesperrte Konten nie)
create or replace function public.is_team_user(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p is not null
     and coalesce((select t.access from public.team_person t where t.user_id = p),
                  exists (select 1 from public.user_role r where r.user_id = p and r.role = 'admin'))
     and not exists (select 1 from public.profiles f where f.user_id = p and f.banned_at is not null)
$$;
revoke all on function public.is_team_user(uuid) from public, anon, authenticated;

create or replace function public.is_team() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team_user(auth.uid())
$$;
revoke all on function public.is_team() from public, anon;
grant execute on function public.is_team() to authenticated;

alter table public.team_person enable row level security;
alter table public.team_activity enable row level security;
revoke all on public.team_person, public.team_activity from anon, authenticated;
grant select on public.team_person, public.team_activity to authenticated;
drop policy if exists "Team liest Personen" on public.team_person;
create policy "Team liest Personen" on public.team_person for select to authenticated using (public.is_team());
drop policy if exists "Team liest Aktivitäten" on public.team_activity;
create policy "Team liest Aktivitäten" on public.team_activity for select to authenticated using (public.is_team());

-- Die Farbe, die im Team am seltensten vorkommt
create or replace function public.team_free_color() returns text
language sql volatile security definer set search_path = public as $$
  select c.color
  from unnest(array['blau', 'gruen', 'orange', 'lila', 'rot', 'tuerkis', 'pink', 'gelb', 'indigo', 'braun']) with ordinality as c(color, pos)
  order by (select count(*) from public.team_person t where t.color = c.color and public.is_team_user(t.user_id)), c.pos
  limit 1
$$;
revoke all on function public.team_free_color() from public, anon, authenticated;

create or replace function public.team_log(p_action text, p_kind text, p_target text, p_title text) returns void
language sql volatile security definer set search_path = public as $$
  insert into public.team_activity (actor, actor_name, action, kind, target, title)
  values (auth.uid(), (select username from public.profiles where user_id = auth.uid()), p_action, p_kind, p_target, left(p_title, 200))
$$;
revoke all on function public.team_log(text, text, text, text) from public, anon, authenticated;

-- Beim Öffnen der Team-Seite: wer bin ich, wer gehört dazu. Wer noch keine Farbe hat, bekommt eine.
create or replace function public.team_enter() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare u uuid;
begin
  if not public.is_team() then raise exception 'Kein Zugriff.'; end if;
  for u in select r.user_id from public.user_role r
            where r.role = 'admin' and public.is_team_user(r.user_id)
              and not exists (select 1 from public.team_person t where t.user_id = r.user_id)
            order by r.granted_at, r.user_id
  loop
    insert into public.team_person (user_id, color) values (u, public.team_free_color()) on conflict do nothing;
  end loop;
  return jsonb_build_object(
    'me', auth.uid(),
    'admin', public.is_admin(),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.user_id, 'username', p.username, 'color', t.color,
               'admin', exists (select 1 from public.user_role r where r.user_id = t.user_id and r.role = 'admin')) order by p.username)
      from public.team_person t join public.profiles p on p.user_id = t.user_id
      where public.is_team_user(t.user_id)), '[]'::jsonb),
    -- Admins sehen auch, wer herausgenommen wurde
    'removed', case when public.is_admin() then coalesce((
      select jsonb_agg(jsonb_build_object('id', t.user_id, 'username', p.username) order by p.username)
      from public.team_person t join public.profiles p on p.user_id = t.user_id
      where t.access = false), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;
revoke all on function public.team_enter() from public, anon;
grant execute on function public.team_enter() to authenticated;

-- Eigene Farbe ändern
create or replace function public.team_set_color(p_color text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_team() then raise exception 'Kein Zugriff.'; end if;
  insert into public.team_person (user_id, color, changed_by) values (auth.uid(), p_color, auth.uid())
  on conflict (user_id) do update set color = excluded.color, changed_at = now(), changed_by = auth.uid();
  perform public.team_log('hat die eigene Farbe geändert', 'team', auth.uid()::text, null);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.team_set_color(text) from public, anon;
grant execute on function public.team_set_color(text) to authenticated;

-- Person ins Team holen oder herausnehmen (nur Admins)
create or replace function public.team_set_access(p_username text, p_access boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t uuid; name text;
begin
  if not public.is_admin() then raise exception 'Kein Zugriff.'; end if;
  if p_access is null then raise exception 'Ungültige Angabe.'; end if;
  select user_id, username into t, name from public.profiles where username = lower(trim(p_username));
  if t is null then raise exception 'Profil nicht gefunden.'; end if;
  if not p_access and t = auth.uid() then raise exception 'Du kannst dich nicht selbst aus dem Team nehmen.'; end if;
  if not p_access and public.protected_from_me(t::text) then raise exception 'Dieses Konto ist geschützt und lässt sich nicht aus dem Team nehmen.'; end if;
  if p_access and exists (select 1 from public.profiles where user_id = t and banned_at is not null) then raise exception 'Ein gesperrtes Konto kann nicht ins Team.'; end if;
  insert into public.team_person (user_id, color, access, changed_by) values (t, public.team_free_color(), p_access, auth.uid())
  on conflict (user_id) do update set access = excluded.access, changed_at = now(), changed_by = auth.uid();
  insert into public.admin_log (admin_id, action, target, detail)
  values (auth.uid(), case when p_access then 'ins team geholt' else 'aus dem team genommen' end, name, null);
  perform public.team_log(case when p_access then 'hat ins Team geholt' else 'hat aus dem Team genommen' end, 'team', t::text, name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.team_set_access(text, boolean) from public, anon;
grant execute on function public.team_set_access(text, boolean) to authenticated;

-- Das Konto "admin" ist ein gemeinsamer Verwaltungs-Login und gehört nicht ins Team (jede Person nutzt ihr eigenes Konto)
insert into public.team_person (user_id, color, access)
select user_id, 'braun', false from public.profiles where username = 'admin'
on conflict do nothing;

notify pgrst, 'reload schema';
