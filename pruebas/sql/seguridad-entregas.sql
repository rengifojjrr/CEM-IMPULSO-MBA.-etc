/* Seguridad, punto 2: un estudiante no se pone su propia nota.
   ==========================================================================
   Se corre en la base LOCAL desechable, nunca en la de verdad:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-entregas.sql
   Cada «✓» es una comprobación que pasó; la primera que falla para todo.

   Sin la migración 20261221000001 fallan las cuatro primeras: Ana abre su
   examen ya calificado, se pone un 100, se marca la entrega como calificada y
   cambia sus respuestas después de entregar. */
\set QUIET on
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('a1000000-0000-4000-8000-00000000000a', 'ana.entregas@example.com'),
  ('d1000000-0000-4000-8000-00000000000d', 'dora.entregas@example.com');
insert into cem_profiles (id, nombre, apellido, email, rol, activo) values
  ('a1000000-0000-4000-8000-00000000000a', 'Ana', 'Entregas', 'ana.entregas@example.com', 'estudiante', true),
  ('d1000000-0000-4000-8000-00000000000d', 'Dora', 'Entregas', 'dora.entregas@example.com', 'admin', true)
on conflict (id) do update set rol = excluded.rol, activo = excluded.activo;
insert into cem_courses (id, nombre) values ('c1000000-0000-4000-8000-00000000000c', 'Curso de prueba de entregas');
insert into cem_assessments (id, course_id, nombre)
values ('e1000000-0000-4000-8000-00000000000e', 'c1000000-0000-4000-8000-00000000000c', 'Examen de prueba');
insert into cem_enrollments (id, profile_id, course_id)
values ('f1000000-0000-4000-8000-00000000000f', 'a1000000-0000-4000-8000-00000000000a', 'c1000000-0000-4000-8000-00000000000c');

create function pg_temp.ser(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p::text, false),
         set_config('request.jwt.claim.role', 'authenticated', false),
         set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false);
$$;

select pg_temp.ser('a1000000-0000-4000-8000-00000000000a') \g /dev/null
set role authenticated;
do $$
declare v uuid;
begin
  begin
    insert into cem_submissions (assessment_id, enrollment_id, intento, estado, puntaje)
    values ('e1000000-0000-4000-8000-00000000000e', 'f1000000-0000-4000-8000-00000000000f', 1, 'calificada', 100);
    raise exception 'FALLA: Ana abrió su examen ya calificado con 100';
  exception when insufficient_privilege then null; end;
  raise notice '✓ una estudiante no abre su examen ya calificado';

  -- Lo que hace la pantalla: abrirlo en blanco y guardar respuestas.
  insert into cem_submissions (assessment_id, enrollment_id, intento, estado)
  values ('e1000000-0000-4000-8000-00000000000e', 'f1000000-0000-4000-8000-00000000000f', 1, 'en_progreso')
  returning id into v;
  update cem_submissions set respuestas = '{"p1":"b"}' where id = v;
  raise notice '✓ lo abre en blanco y guarda sus respuestas, como siempre';

  begin
    update cem_submissions set puntaje = 100 where id = v;
    raise exception 'FALLA: Ana se puso un 100';
  exception when insufficient_privilege then null; end;
  raise notice '✓ no se pone la nota';

  begin
    update cem_submissions set estado = 'calificada', calificado_en = now(),
      calificado_por = 'd1000000-0000-4000-8000-00000000000d' where id = v;
    raise exception 'FALLA: Ana se marcó la entrega como calificada por Dora';
  exception when insufficient_privilege then null; end;
  raise notice '✓ ni se la marca calificada en nombre de otra persona';

  begin
    update cem_submissions set respuestas = '{"p1":"b"}', feedback = 'Excelente' where id = v;
    raise exception 'FALLA: Ana se escribió el comentario del docente';
  exception when insufficient_privilege then null; end;
  raise notice '✓ ni se escribe el comentario del docente junto con sus respuestas';
end $$;
reset role;

-- La entrega queda entregada (lo hace la función de la casa, como su dueño).
update cem_submissions set entregado_en = now(), estado = 'entregada'
 where enrollment_id = 'f1000000-0000-4000-8000-00000000000f';

select pg_temp.ser('a1000000-0000-4000-8000-00000000000a') \g /dev/null
set role authenticated;
do $$ begin
  begin
    update cem_submissions set respuestas = '{"p1":"c"}'
     where enrollment_id = 'f1000000-0000-4000-8000-00000000000f';
    raise exception 'FALLA: Ana cambió sus respuestas después de entregar';
  exception when insufficient_privilege then null; end;
  raise notice '✓ entregada, ya no cambia sus respuestas';
end $$;
reset role;

-- El equipo (y el docente) siguen calificando como siempre.
select pg_temp.ser('d1000000-0000-4000-8000-00000000000d') \g /dev/null
set role authenticated;
do $$ declare n int; begin
  update cem_submissions set rubrica_puntos = '{"claridad":3}', puntaje = 85, estado = 'calificada'
   where enrollment_id = 'f1000000-0000-4000-8000-00000000000f';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALLA: el equipo no pudo calificar (% filas)', n; end if;
  raise notice '✓ el equipo pone la nota y el desglose de la rúbrica';
end $$;
reset role;
