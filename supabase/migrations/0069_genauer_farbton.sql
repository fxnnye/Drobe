-- 0069: Mit der Pipette gewählte Farbtöne sehen auch andere. Feed, Suche, Profile und Anzeigen liefern dazu
-- das Feld `shade` (Hex-Code), aber nur für selbst gewählte Töne (data.pick), nicht für automatisch erkannte.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen. Tabellen und Daten bleiben unverändert,
-- die Schemaversion auch. Die App läuft mit und ohne diese Änderung.
--
-- Wie 0062: Die Funktionen werden nicht neu abgeschrieben. Der Block nimmt die Fassung, die gerade in der
-- Datenbank läuft, und ergänzt vor jedem `'color', i.color` das neue Feld. Nochmal ausführen schadet nicht.

do $$
declare
  v_at  constant text := $q$'color', i.color,$q$;
  v_add constant text := $q$'shade', case when i.data->>'pick' = 'true' then i.hex end, 'color', i.color,$q$;
  v_fn regprocedure;
  v_def text;
  v_done int := 0;
begin
  for v_fn in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and position(v_at in p.prosrc) > 0
  loop
    v_def := pg_get_functiondef(v_fn);
    continue when position($q$'shade', case$q$ in v_def) > 0; -- liefert ihn schon
    execute replace(v_def, v_at, v_add);
    v_done := v_done + 1;
    raise notice 'ergänzt: %', v_fn;
  end loop;
  raise notice '% Funktionen ergänzt', v_done;
end $$;

notify pgrst, 'reload schema';
