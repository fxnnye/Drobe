-- 0064: Weitere Fotos eines Teils („…-p1“ bis „…-p7“) dürfen so gelesen werden wie das Hauptbild.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.
--
-- Ein Teil kann jetzt bis zu 8 Fotos haben: das freigestellte Titelbild und bis zu 7 weitere.
-- Hochladen darf man sie schon in den eigenen Ordner; ohne diese Migration sieht sie aber nur der Besitzer selbst.
-- Die Regeln bleiben so streng wie vorher: fremde Fotos nur bei öffentlichen, nicht gelöschten Teilen;
-- Käufer zusätzlich, solange ihre Übergabe offen ist.

create or replace function public.is_public_object(obj_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.items i
                 where i.user_id::text = (storage.foldername(obj_name))[1]
                   and (storage.filename(obj_name) in ('items-' || i.id, 'items-' || i.id || '-t')
                        or storage.filename(obj_name) in (select 'items-' || i.id || '-p' || n from generate_series(1, 7) n))
                   and not i.deleted and i.visibility = 'public')
      or exists (select 1 from public.outfits o
                 where o.user_id::text = (storage.foldername(obj_name))[1]
                   and storage.filename(obj_name) in ('outfits-' || o.id, 'outfits-' || o.id || '-t')
                   and not o.deleted and o.vis = 'public')
$$;

create or replace function public.is_transfer_object(obj_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.item_transfer t
                 where t.status = 'pending' and t.to_user = auth.uid()
                   and t.from_user::text = (storage.foldername(obj_name))[1]
                   and (storage.filename(obj_name) in ('items-' || t.item_id, 'items-' || t.item_id || '-t')
                        or storage.filename(obj_name) in (select 'items-' || t.item_id || '-p' || n from generate_series(1, 7) n)))
$$;

notify pgrst, 'reload schema';
