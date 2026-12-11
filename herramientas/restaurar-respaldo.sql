/* El simulacro de restauración: una copia de herramientas/respaldo-sacar.sh,
   restaurada en la base desechable, y comprobada.
   No se corre a mano: lo corre herramientas/respaldo-probar.sh <carpeta>.

   Comprueba dos cosas:
   1. Que cada tabla quedó IGUAL a la copia: mismas filas y misma huella de su
      contenido. Una fila de menos o un valor cambiado se notan.
   2. Que la app funciona con esos datos: la verificación pública de un
      certificado de verdad responde lo que tiene que responder. */
\set QUIET on
\set ON_ERROR_STOP on

-- Sólo en la base desechable, que se conecta por socket local. Contra una base
-- por red (la de verdad) esto vaciaría tablas: se niega.
select inet_server_addr() is null as es_local \gset
\if :es_local
\else
  \echo 'FALLA: el simulacro sólo corre en la base desechable (herramientas/respaldo-probar.sh)'
  \quit
\endif
\getenv carpeta CEM_RESPALDO
\if :{?carpeta}
\else
  \echo 'FALLA: falta CEM_RESPALDO, la carpeta de la copia'
  \quit
\endif
\cd :carpeta

-- Las filas entran tal cual estaban: sin disparadores (que pondrían fechas de
-- ahora o mandarían correos) ni comprobar claves ajenas en el camino.
set session_replication_role = replica;
set timezone = 'UTC'; set datestyle = 'ISO, YMD'; set intervalstyle = 'postgres'; set extra_float_digits = 1;
\i restaurar.sql
set session_replication_role = origin;

do $$
declare
  m record;
  n int := 0;
  v_tablas int;
  v_filas bigint;
begin
  for m in
    select coalesce(c.tabla, l.tabla) tabla, c.filas filas_copia, l.filas filas_local
    from copia_manifiesto c full join local_manifiesto l using (tabla)
    where c.filas is distinct from l.filas or c.huella is distinct from l.huella
    order by 1
  loop
    raise warning '%', format('FALLA: %s — en la copia %s filas, restauradas %s%s', m.tabla,
      coalesce(m.filas_copia::text, 'ninguna'), coalesce(m.filas_local::text, 'ninguna'),
      case when m.filas_copia = m.filas_local then ' (las mismas filas, pero con otro contenido)' else '' end);
    n := n + 1;
  end loop;
  if n > 0 then raise exception 'FALLA: % tabla(s) no quedaron iguales a la copia', n; end if;
  select count(*), coalesce(sum(filas), 0) into v_tablas, v_filas from copia_manifiesto;
  raise notice '✓ % tablas y % filas restauradas, idénticas a la copia (filas y huella de cada tabla)', v_tablas, v_filas;
end $$;

-- La app con esos datos: lo que hace la página pública de verificación, como
-- la haría alguien sin cuenta.
-- (Siempre una fila: si la tabla está vacía, la variable queda sin poner.)
select (select id from cert_certificates order by created_at desc limit 1) as cert_id,
       (select codigo from cem_certificates where estado = 'emitido' order by emitido_en desc nulls last limit 1) as cem_codigo \gset
select set_config('request.jwt.claims', '{"role":"anon"}', false), set_config('request.jwt.claim.role', 'anon', false) \g /dev/null
set role anon;
\if :{?cert_id}
select count(*) = 1 as ok from get_certificado_publico(:'cert_id'::uuid) \gset
\if :ok
\echo '✓ la verificación pública de un certificado del generador responde con los datos restaurados'
\else
\echo 'FALLA: la verificación pública no encuentra un certificado que está en la copia'
\endif
\else
\echo '· la copia no trae certificados del generador: esa verificación no se prueba'
\endif
\if :{?cem_codigo}
select (cem_verify_certificate(:'cem_codigo')->>'codigo') is not null as ok \gset
\if :ok
\echo '✓ la verificación pública de un certificado de la plataforma responde con los datos restaurados'
\else
\echo 'FALLA: la verificación por código no encuentra un certificado emitido que está en la copia'
\endif
\else
\echo '· la copia no trae certificados emitidos de la plataforma: esa verificación no se prueba'
\endif
reset role;
