/* Seguridad, punto 16: ninguna función de la aplicación con el search_path sin fijar.
   Se corre en la base LOCAL desechable:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-search-path.sql
   Es lo mismo que mira el asesor de Supabase («function_search_path_mutable»),
   limitado a lo nuestro (cem_*, cert_*). Sin la migración 20261211000003 falla
   con las cinco del fondo de becas. */
\set QUIET on
\set ON_ERROR_STOP on
do $$ declare v text; begin
  select string_agg(p.proname, ', ' order by p.proname) into v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f'
     and (p.proname like 'cem\_%' or p.proname like 'cert\_%')
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  if v is not null then raise exception 'FALLA: sin search_path fijo: %', v; end if;
  raise notice '✓ todas las funciones cem_* y cert_* llevan el search_path fijo';
  -- Y siguen haciendo lo mismo.
  if cem_becas_numero('DON', 7) <> 'DON-000007' then raise exception 'FALLA: cem_becas_numero cambió'; end if;
  raise notice '✓ y siguen dando lo mismo (DON-000007)';
end $$;
