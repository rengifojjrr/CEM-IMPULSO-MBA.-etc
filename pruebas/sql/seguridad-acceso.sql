/* Seguridad, puntos 1 y 2: lo que una cuenta no puede hacerse a sí misma.
   ==========================================================================
   Se corre en la base LOCAL desechable, nunca en la de verdad:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-acceso.sql
   Cada «✓» es una comprobación que pasó; la primera que falla para todo.

   Sin la migración 20261211000001 fallan las cinco primeras: una estudiante
   se marca el documento como verificado, se cambia el correo, reclama los
   diplomas de otra persona con el código de su QR y lee el anuncio que era
   sólo para el equipo. */
\set QUIET on
\set ON_ERROR_STOP on

-- Tres personas: Ana (estudiante), Beto (estudiante, dueño de un diploma) y
-- Coral (del equipo).
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000000a', 'ana@example.com'),
  ('b0000000-0000-4000-8000-00000000000b', 'beto@example.com'),
  ('c0000000-0000-4000-8000-00000000000c', 'coral@example.com');
insert into cem_profiles (id, nombre, apellido, email, rol, activo) values
  ('a0000000-0000-4000-8000-00000000000a', 'Ana', 'Prueba', 'ana@example.com', 'estudiante', true),
  ('b0000000-0000-4000-8000-00000000000b', 'Beto', 'Prueba', 'beto@example.com', 'estudiante', true),
  ('c0000000-0000-4000-8000-00000000000c', 'Coral', 'Prueba', 'coral@example.com', 'admin', true)
on conflict (id) do update set nombre = excluded.nombre, apellido = excluded.apellido,
  email = excluded.email, rol = excluded.rol, activo = excluded.activo;
-- El diploma de Beto, con su cédula: el código va en su QR, que él comparte.
insert into cert_certificates (id, estado, datos)
values ('e0000000-0000-4000-8000-00000000000e', 'vigente', '{"Nombre":"Beto Prueba","cedula":"22.222.222"}');
insert into cem_announcements (titulo, cuerpo, audiencia, estado)
values ('Sólo para el equipo', 'Cifras internas', 'administrativos', 'enviado'),
       ('Para todos', 'Hola a todos', 'todos', 'enviado'),
       ('Borrador', 'Aún no', 'todos', 'borrador');

-- Ser alguien: el andamio lee la persona de request.jwt.claim.sub.
create function pg_temp.ser(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p::text, false),
         set_config('request.jwt.claim.role', 'authenticated', false),
         set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false);
$$;

select pg_temp.ser('a0000000-0000-4000-8000-00000000000a') \g /dev/null
set role authenticated;
do $$ begin
  begin
    update cem_profiles set documento_verificado_en = now() where id = auth.uid();
    raise exception 'FALLA: Ana se marcó el documento como verificado';
  exception when insufficient_privilege then null; end;
  raise notice '✓ una estudiante no se marca el documento como verificado';

  begin
    update cem_profiles set email = 'otra@example.com' where id = auth.uid();
    raise exception 'FALLA: Ana se cambió el correo del perfil';
  exception when insufficient_privilege then null; end;
  raise notice '✓ ni se cambia el correo al que le llegan los avisos';

  begin
    update cem_profiles set rol = 'admin' where id = auth.uid();
    raise exception 'FALLA: Ana se hizo admin';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  raise notice '✓ ni se pone el rol de administradora';

  -- Lo de siempre sí: su nombre y su teléfono.
  update cem_profiles set telefono = '+58 412 0000000', documento = '22.222.222' where id = auth.uid();
  raise notice '✓ su nombre, su teléfono y su documento (sin verificar) los sigue editando';

  begin
    perform cem_reclamar_certificados('https://escuelacem.com/certificados/verificar.html?c=e0000000-0000-4000-8000-00000000000e');
    raise exception 'FALLA: Ana reclamó el diploma de Beto con el código de su QR';
  exception when insufficient_privilege then null; end;
  raise notice '✓ con el código del QR de otra persona (y su cédula copiada) no se reclama nada';

  if exists (select 1 from cem_announcements where titulo in ('Sólo para el equipo', 'Borrador')) then
    raise exception 'FALLA: Ana lee anuncios que no son para ella';
  end if;
  if not exists (select 1 from cem_announcements where titulo = 'Para todos') then
    raise exception 'FALLA: Ana no ve el anuncio para todos';
  end if;
  raise notice '✓ los anuncios: ve el de todos; no el del equipo ni el borrador';
end $$;
reset role;

-- Beto, con su cédula aprobada por el equipo, sí puede reclamar el suyo.
update cem_profiles set documento = '22222222' where id = 'b0000000-0000-4000-8000-00000000000b';
insert into cem_identidad (profile_id, estado) values ('b0000000-0000-4000-8000-00000000000b', 'aprobado');
select pg_temp.ser('b0000000-0000-4000-8000-00000000000b') \g /dev/null
set role authenticated;
do $$ declare r jsonb; begin
  r := cem_reclamar_certificados('e0000000-0000-4000-8000-00000000000e');
  if not coalesce((r->>'ok')::boolean, false) or (r->>'certificados')::int <> 1 then
    raise exception 'FALLA: Beto no pudo reclamar el suyo: %', r;
  end if;
  raise notice '✓ el dueño, con el documento verificado, reclama el suyo';
  begin
    update cem_profiles set documento = '33333333' where id = auth.uid();
    raise exception 'FALLA: con el documento verificado, Beto se lo cambió';
  exception when insufficient_privilege then null; end;
  raise notice '✓ y con el documento verificado ya no se lo cambia solo';
end $$;
reset role;

-- El equipo sí corrige.
select pg_temp.ser('c0000000-0000-4000-8000-00000000000c') \g /dev/null
set role authenticated;
do $$ begin
  update cem_profiles set email = 'beto.nuevo@example.com', documento = '22222223'
   where id = 'b0000000-0000-4000-8000-00000000000b';
  if not exists (select 1 from cem_profiles where email = 'beto.nuevo@example.com') then
    raise exception 'FALLA: el equipo no pudo corregir';
  end if;
  if (select count(*) from cem_announcements) <> 3 then
    raise exception 'FALLA: el equipo no ve todos los anuncios';
  end if;
  raise notice '✓ el equipo corrige el correo y el documento, y ve todos los anuncios';
end $$;
reset role;
