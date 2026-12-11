/* Seguridad, punto 8: lo que se reparte una vez, aunque lo pidan dos a la vez.
   ==========================================================================
   Se corre en la base LOCAL desechable:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-carreras.sql

   Dos sesiones de verdad (la segunda por dblink) piden lo mismo a la vez: la
   primera lo hace y se queda con la transacción abierta; la segunda llega
   mientras tanto. Sin la migración 20261211000004 la segunda también pasa:
   el mismo premio se canjea dos veces y el mismo pago se resta dos veces de
   la cuota. Con ella, la segunda espera y entonces ve que ya está hecho. */
\set QUIET on
\set ON_ERROR_STOP on
create extension if not exists dblink;

insert into auth.users (id, email) values ('c0000000-0000-4000-8000-0000000000c1', 'cobra@example.com');
insert into cem_profiles (id, nombre, apellido, email, rol, activo)
values ('c0000000-0000-4000-8000-0000000000c1', 'Cobra', 'Prueba', 'cobra@example.com', 'admin', true)
on conflict (id) do update set rol = 'admin', activo = true;
insert into cem_campanas (id, codigo, tipo, nombre, activa, premio_tipo, premio_texto)
values ('ca000000-0000-4000-8000-0000000000ca', 'prueba', 'registro', 'Prueba', true, 'regalo', 'Un regalo');
insert into cem_premios (codigo, campana_id) values ('PRUEBA-AAAAA', 'ca000000-0000-4000-8000-0000000000ca');
insert into cem_courses (id, nombre) values ('c0c00000-0000-4000-8000-0000000000c0', 'Curso de prueba');
insert into cem_enrollments (id, profile_id, course_id)
values ('e0e00000-0000-4000-8000-0000000000e0', 'c0000000-0000-4000-8000-0000000000c1', 'c0c00000-0000-4000-8000-0000000000c0');
insert into cem_installments (id, enrollment_id, numero, monto, saldo)
values ('1a000000-0000-4000-8000-0000000000a1', 'e0e00000-0000-4000-8000-0000000000e0', 1, 100, 100);
insert into cem_payments (id, enrollment_id, installment_id, monto, referencia)
values ('9a000000-0000-4000-8000-0000000000a9', 'e0e00000-0000-4000-8000-0000000000e0',
        '1a000000-0000-4000-8000-0000000000a1', 50, 'REF-CARRERA-1');

-- La segunda sesión: la misma base, la misma persona del equipo.
select dblink_connect('otra', format('host=%s port=%s user=postgres dbname=%s',
  split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database())) \g /dev/null
select * from dblink('otra', $q$select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-0000000000c1', false)$q$) as t(x text) \g /dev/null
select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-0000000000c1', false) \g /dev/null

-- ── El premio: dos canjes del mismo código a la vez.
begin;
select cem_premio_canjear('PRUEBA-AAAAA') \g /dev/null
select dblink_send_query('otra', $q$select cem_premio_canjear('PRUEBA-AAAAA')$q$) \g /dev/null
select pg_sleep(0.5) \g /dev/null
commit;
do $$ declare v_err text; begin
  perform * from dblink_get_result('otra', false) as t(r jsonb);
  v_err := dblink_error_message('otra');
  perform * from dblink_get_result('otra', false) as t(r jsonb);
  if v_err is null or v_err = 'OK' or v_err not like '%ya se canjeó%' then
    raise exception 'FALLA: el mismo premio se canjeó dos veces a la vez (la segunda dijo: %)', coalesce(v_err, 'nada');
  end if;
  raise notice '✓ dos canjes a la vez del mismo premio: uno pasa, el otro ve que ya se canjeó';
end $$;

-- ── El pago: dos aprobaciones del mismo pago a la vez.
begin;
select cem_aprobar_pago('9a000000-0000-4000-8000-0000000000a9', null) \g /dev/null
select dblink_send_query('otra', $q$select cem_aprobar_pago('9a000000-0000-4000-8000-0000000000a9', null)$q$) \g /dev/null
select pg_sleep(0.5) \g /dev/null
commit;
do $$ declare v_err text; v_saldo numeric; begin
  perform * from dblink_get_result('otra', false) as t(r text);
  v_err := dblink_error_message('otra');
  perform * from dblink_get_result('otra', false) as t(r text);
  select saldo into v_saldo from cem_installments where id = '1a000000-0000-4000-8000-0000000000a1';
  if v_saldo <> 50 then
    raise exception 'FALLA: el pago de 50 se restó dos veces: la cuota de 100 quedó en % (la segunda dijo: %)', v_saldo, coalesce(v_err, 'nada');
  end if;
  raise notice '✓ dos aprobaciones a la vez del mismo pago: la cuota de 100 queda en 50, no en 0';
end $$;
select dblink_disconnect('otra') \g /dev/null
