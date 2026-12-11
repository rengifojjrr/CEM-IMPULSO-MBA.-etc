/* Seguridad, puntos 9 y 12: el tablero de proyectos (proyectos.html) se usa
   sin cuenta, por enlace. Que siga funcionando así, pero con tope.
   Se corre en la base LOCAL desechable:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-proyectos.sql
   Sin la migración 20261211000008 falla la primera: 25 proyectos nuevos
   seguidos desde el mismo origen, sin freno. */
\set QUIET on
\set ON_ERROR_STOP on
create function pg_temp.desde(p_ip text) returns void language sql as $f$
  select set_config('request.headers', json_build_object('x-forwarded-for', p_ip || ', 10.0.0.1')::text, false);
$f$;
grant execute on function pg_temp.desde(text) to anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false), set_config('request.jwt.claim.role', 'anon', false) \g /dev/null
set role anon;
do $$
declare
  i int;
  v_frenado int := 0;
  v_primero uuid;
  v_estado jsonb;
begin
  perform pg_temp.desde('203.0.113.7');
  for i in 1..25 loop
    begin
      perform upsert_pm_project(case when i = 1 then 'a0000000-0000-4000-8000-0000000000a1'::uuid else gen_random_uuid() end,
        '{"nombre":"Prueba"}', '{"tareas":[]}');
    exception when sqlstate '54000' then v_frenado := v_frenado + 1;
    end;
  end loop;
  if v_frenado <> 5 then raise exception 'FALLA: de 25 proyectos nuevos seguidos se frenaron % (tenían que ser 5: el tope es 20)', v_frenado; end if;
  raise notice '✓ crear proyectos sin cuenta: a los 20 por hora desde un origen, para';

  -- Guardar uno que ya existe sigue funcionando (el tablero guarda solo).
  -- (Sin cuenta no se puede listar proyectos: sólo abrir uno por su enlace.)
  v_primero := 'a0000000-0000-4000-8000-0000000000a1';
  v_estado := jsonb_build_object('tareas', (select jsonb_agg(jsonb_build_object('id', 'T-' || g, 'titulo', repeat('x', 400))) from generate_series(1, 120) g));
  perform upsert_pm_project(v_primero, '{"nombre":"Prueba"}', v_estado);
  raise notice '✓ editar un proyecto que ya existe no cuenta (y uno de unos 50 kB se guarda)';

  -- Otro origen sí puede.
  perform pg_temp.desde('198.51.100.9');
  perform upsert_pm_project(gen_random_uuid(), '{}', '{}');
  raise notice '✓ desde otro origen se sigue pudiendo crear';

  -- Tamaño.
  begin
    perform upsert_pm_project(v_primero, '{}', jsonb_build_object('relleno', repeat('x', 2100000)));
    raise exception 'FALLA: se guardó un proyecto de más de 2 MB';
  exception when sqlstate '54000' then null;
  end;
  begin
    perform log_pm_project_event(v_primero, 'nota', 'ok', jsonb_build_object('relleno', repeat('x', 30000)));
    raise exception 'FALLA: se guardó un evento con un detalle de 30 kB';
  exception when sqlstate '54000' then null;
  end;
  perform log_pm_project_event(v_primero, 'nota', repeat('r', 2000), '{}');
  raise notice '✓ un proyecto de más de 2 MB o un evento de más de 20 kB, no; el resumen se recorta';
end $$;
reset role;
do $$ begin
  if (select max(length(summary)) from pm_project_events) <> 500 then
    raise exception 'FALLA: el resumen no quedó recortado a 500';
  end if;
end $$;
set role anon;
do $$
declare i int; v_frenado int := 0; v_p uuid := 'a0000000-0000-4000-8000-0000000000a1';
begin
  perform pg_temp.desde('192.0.2.44');
  for i in 1..310 loop
    begin
      perform log_pm_project_event(v_p, 'nota', 'evento ' || i, '{}');
    exception when sqlstate '54000' then v_frenado := v_frenado + 1;
    end;
  end loop;
  if v_frenado <> 10 then raise exception 'FALLA: de 310 eventos seguidos se frenaron % (el tope es 300)', v_frenado; end if;
  raise notice '✓ anotar eventos: a los 300 por hora desde un origen, para';
end $$;
reset role;
