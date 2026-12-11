/* Seguridad, punto 9: ningún código se puede probar sin fin.
   Se corre en la base LOCAL desechable:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-intentos.sql
   Sin la migración 20261211000006 falla la primera: alguien sin cuenta prueba
   cien códigos de premio seguidos y la base le contesta los cien. */
\set QUIET on
\set ON_ERROR_STOP on
insert into auth.users (id, email) values ('c0000000-0000-4000-8000-0000000000d1', 'coral@example.com');
insert into cem_profiles (id, nombre, apellido, email, rol, activo)
values ('c0000000-0000-4000-8000-0000000000d1', 'Coral', 'Prueba', 'coral@example.com', 'admin', true)
on conflict (id) do update set rol = 'admin', activo = true;
insert into cem_campanas (id, codigo, tipo, nombre, activa, premio_tipo, premio_texto)
values ('ca000000-0000-4000-8000-0000000000d2', 'promo', 'registro', 'Promo', true, 'regalo', 'Un regalo');

create function pg_temp.desde(p_ip text) returns void language sql as $$
  select set_config('request.headers', json_build_object('x-forwarded-for', p_ip || ', 10.0.0.1')::text, false);
$$;

-- Sin sesión, desde una dirección.
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', 'anon', false) \g /dev/null
select pg_temp.desde('203.0.113.7') \g /dev/null
set role anon;
do $$ declare i int; n int := 0; begin
  for i in 1..100 loop
    begin
      perform cem_premio_comprobar('PROMO-' || lpad(i::text, 5, 'A'));
      n := n + 1;
    exception when sqlstate '54000' then exit; end;
  end loop;
  if n > 20 then raise exception 'FALLA: % códigos probados seguidos sin freno', n; end if;
  raise notice '✓ premios: a los 20 intentos desde un origen, para (contestó %)', n;
end $$;
reset role;

-- Repartido entre muchas direcciones: el freno global de códigos que no existen.
select pg_temp.desde('198.51.100.1') \g /dev/null
do $$ declare i int; n int := 0; begin
  for i in 1..260 loop
    perform set_config('request.headers', json_build_object('x-forwarded-for', '198.51.' || (i / 200) || '.' || (i % 200))::text, false);
    begin
      set local role anon;
      perform cem_premio_comprobar('PROMO-Z' || lpad(i::text, 4, '0'));
      n := n + 1;
    exception when sqlstate '54000' then exit; end;
  end loop;
  reset role;
  if n > 201 then raise exception 'FALLA: % códigos falsos desde % direcciones sin freno global', n, n; end if;
  raise notice '✓ premios: repartiendo direcciones, el tope global para a los % códigos que no existen', n;
end $$;
reset role;

-- El equipo, que los canjea, no tiene tope.
select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-0000000000d1', false),
       set_config('request.jwt.claim.role', 'authenticated', false) \g /dev/null
set role authenticated;
do $$ begin
  perform cem_premio_comprobar('PROMO-XXXXX');
  raise notice '✓ el equipo sigue comprobando códigos aunque el freno global esté puesto';
end $$;
reset role;

-- Pedir códigos por correo: diez por hora desde un origen.
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', 'anon', false) \g /dev/null
select pg_temp.desde('192.0.2.55') \g /dev/null
set role anon;
do $$ declare i int; n int := 0; begin
  for i in 1..30 loop
    begin
      perform cem_campana_pedir('promo', 'persona' || i || '@example.com');
      n := n + 1;
    exception when sqlstate '54000' then exit; end;
  end loop;
  if n > 10 then raise exception 'FALLA: % correos con códigos pedidos seguidos sin freno', n; end if;
  raise notice '✓ pedir códigos: a los 10 correos desde un origen, para';
end $$;
reset role;
