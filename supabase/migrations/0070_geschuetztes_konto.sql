-- 0070: Geschützte Konten (Inhaber). Auch andere Admins können ein geschütztes Konto nicht sperren, nicht löschen,
-- ihm keine Rolle nehmen und seine Fotos nicht löschen. Die Prüfung sitzt in der Datenbank selbst (Trigger),
-- gilt also für jede Funktion, auch für künftige. Das Konto selbst darf alles wie bisher, auch sich löschen.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen. Welches Konto geschützt ist, steht bewusst nicht im Repository:
--   insert into public.protected_account (user_id) select id from auth.users where lower(email) = lower('<E-Mail>') on conflict do nothing;
-- Schutz aufheben (geht nur im SQL-Editor):  delete from public.protected_account where user_id = '<Konto-ID>';

create table if not exists public.protected_account (
  user_id  uuid primary key, -- bewusst ohne Fremdschlüssel: der Eintrag muss beim Löschversuch noch da sein
  added_at timestamptz not null default now()
);
alter table public.protected_account enable row level security;
revoke all on public.protected_account from anon, authenticated;

-- true, wenn das Konto geschützt ist und gerade jemand anderes handelt
create or replace function public.protected_from_me(p_user text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.protected_account where user_id::text = p_user and user_id is distinct from auth.uid())
$$;
revoke all on function public.protected_from_me(text) from public, anon;
grant execute on function public.protected_from_me(text) to authenticated;

create or replace function public.guard_protected_account() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.protected_from_me(old.user_id::text) then
    raise exception 'Dieses Konto ist geschützt und lässt sich nicht sperren, löschen oder herabstufen.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_protected_account() from public, anon, authenticated;

-- Rollen: nicht entziehen und nicht umschreiben (granted_by darf sich ändern, wenn der Vergebende sein Konto löscht)
drop trigger if exists protected_role on public.user_role;
create trigger protected_role before delete or update of user_id, role on public.user_role
  for each row execute function public.guard_protected_account();

-- Sperren: schlägt diese Zeile fehl, wird die ganze Sperre zurückgerollt (auch in auth.users)
drop trigger if exists protected_ban on public.profiles;
create trigger protected_ban before update of banned_at on public.profiles
  for each row when (new.banned_at is not null and new.banned_at is distinct from old.banned_at)
  execute function public.guard_protected_account();

-- Löschen: auch über den Umweg auth.users, weil das Profil mitgelöscht würde
drop trigger if exists protected_delete on public.profiles;
create trigger protected_delete before delete on public.profiles
  for each row execute function public.guard_protected_account();

-- Fotos: die Verwaltung löscht beim Konto-Löschen zuerst die Bilder, deshalb auch dort sperren
drop policy if exists "Fotos geschützter Konten bleiben" on storage.objects;
create policy "Fotos geschützter Konten bleiben" on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'images' or not public.protected_from_me((storage.foldername(name))[1]));

notify pgrst, 'reload schema';
