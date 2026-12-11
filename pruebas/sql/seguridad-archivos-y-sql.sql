/* Seguridad, puntos 12 y 13: qué se sube al almacén público, y la inyección SQL.
   Se corre en la base LOCAL desechable:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-archivos-y-sql.sql
   Sin la migración 20261211000005 falla la primera: una cuenta sube un .html
   a su carpeta del almacén público. Los tipos y el tamaño los aplica el
   servidor de archivos de Supabase, no la base: aquí se comprueba que el
   depósito los tiene puestos. */
\set QUIET on
\set ON_ERROR_STOP on
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-0000000000f1', 'ana@example.com'),
  ('c0000000-0000-4000-8000-0000000000f2', 'coral@example.com');
insert into cem_profiles (id, nombre, apellido, email, rol, activo) values
  ('a0000000-0000-4000-8000-0000000000f1', 'Ana', 'Prueba', 'ana@example.com', 'estudiante', true),
  ('c0000000-0000-4000-8000-0000000000f2', 'Coral', 'Prueba', 'coral@example.com', 'admin', true)
on conflict (id) do update set rol = excluded.rol, activo = true;
-- En Supabase, authenticated puede escribir en storage.objects y lo que manda
-- son las políticas; el andamio local no da ese permiso, y sin él la prueba
-- pasaría por la razón equivocada.
grant select, insert on storage.objects to authenticated;
insert into cert_certificates (id, estado, datos) values
  ('e0000000-0000-4000-8000-0000000000f3', 'vigente', '{"Nombre":"Beto Prueba","cedula":"22.222.222"}'),
  ('e0000000-0000-4000-8000-0000000000f4', 'vigente', '{"Nombre":"Carla Prueba","cedula":"33.333.333"}');

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000000f1', false),
       set_config('request.jwt.claim.role', 'authenticated', false) \g /dev/null
set role authenticated;
do $$ begin
  begin
    insert into storage.objects (bucket_id, name) values ('cem-assets', 'perfiles/a0000000-0000-4000-8000-0000000000f1/falsa.html');
    raise exception 'FALLA: una cuenta subió un .html a su carpeta del almacén público';
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name) values ('cem-assets', 'perfiles/a0000000-0000-4000-8000-0000000000f1/dibujo.svg');
    raise exception 'FALLA: una cuenta subió un .svg a su carpeta del almacén público';
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name) values ('cem-assets', 'perfiles/b0000000-0000-4000-8000-000000000000/foto.jpg');
    raise exception 'FALLA: una cuenta subió a la carpeta de otra';
  exception when insufficient_privilege then null; end;
  insert into storage.objects (bucket_id, name) values ('cem-assets', 'perfiles/a0000000-0000-4000-8000-0000000000f1/foto.JPG');
  raise notice '✓ en su carpeta: la foto sí; un .html, un .svg o la carpeta de otra, no';
end $$;
reset role;

do $$ declare b record; begin
  select * into b from storage.buckets where id = 'cem-assets';
  if b.file_size_limit is null or b.allowed_mime_types is null
     or 'text/html' = any(b.allowed_mime_types) or 'image/svg+xml' = any(b.allowed_mime_types)
     or exists (select 1 from unnest(b.allowed_mime_types) t where t like '%*%') then
    raise exception 'FALLA: el depósito público acepta cualquier cosa (tamaño %, tipos %)', b.file_size_limit, b.allowed_mime_types;
  end if;
  if not ('image/jpeg' = any(b.allowed_mime_types) and 'application/pdf' = any(b.allowed_mime_types)) then
    raise exception 'FALLA: el depósito ya no acepta lo que sí se usa (fotos y PDF)';
  end if;
  raise notice '✓ el depósito público tiene tope de tamaño y una lista de tipos sin HTML ni SVG';
end $$;

-- ── 13 · Inyección: lo que se escribe en un buscador es texto, no SQL.
select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-0000000000f2', false) \g /dev/null
set role authenticated;
do $$ declare n int; t text; begin
  foreach t in array array[$x$' or 1=1 --$x$, $x$'; drop table cert_certificates; --$x$, $x$%' union select * from cem_integraciones --$x$, $x$\'); delete from cem_profiles; --$x$] loop
    select count(*) into n from list_cert_certificates(t);
    if n <> 0 then raise exception 'FALLA: la búsqueda «%» devolvió % diplomas', t, n; end if;
  end loop;
  select count(*) into n from list_cert_certificates('Beto');
  if n <> 1 then raise exception 'FALLA: la búsqueda normal dejó de funcionar (% resultados)', n; end if;
  raise notice '✓ buscar «'' or 1=1 --», «''; drop table…» y compañía no devuelve nada ni rompe nada; buscar «Beto» sigue dando uno';
end $$;
reset role;
do $$ begin
  if (select count(*) from cert_certificates) < 2 or (select count(*) from cem_profiles) < 2 then
    raise exception 'FALLA: algo se borró';
  end if;
  raise notice '✓ las tablas siguen ahí, enteras';
end $$;
