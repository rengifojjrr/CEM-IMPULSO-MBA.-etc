-- Seguridad, punto 2 (docs/SEGURIDAD.md): la nota la pone el docente, no el estudiante.
--
-- Revisión del 21/12/2026 (lección del video de «asignación masiva»: un campo de
-- estado o de dinero que viaja en la petición y nadie comprueba). La política
-- cem_sub_update deja a quien es dueño de la inscripción actualizar su entrega,
-- y el permiso de columna de «authenticated» incluye puntaje, estado,
-- calificado_por, calificado_en, feedback y rubrica_puntos. La pantalla del
-- estudiante sólo manda «respuestas», pero cualquiera con su sesión podía
-- pedirle a la base:
--   update cem_submissions set puntaje = 100, estado = 'calificada' where id = …
-- y quedaba aprobado, con el certificado detrás. Lo mismo al crear la entrega
-- (cem_sub_insert): podía nacer ya calificada.
--
-- Ese día había 0 entregas en la base: no se usó.
--
-- Arreglo: un disparador SIN security definer (así current_user dice quién
-- escribe, como cem_perfil_campos_del_equipo). Las funciones de la casa
-- (cem_submit_assessment, cem_poner_nota, cem_grade_submission,
-- cem_reabrir_entrega, cem_iniciar_intento) corren como su dueño y no pasan por
-- aquí; el equipo y los docentes siguen como estaban (calificar.html guarda el
-- desglose de la rúbrica directo). A un estudiante:
--   · al crear la entrega, sólo se le deja abrirla «en progreso», sin nota;
--   · al cambiarla, sólo sus respuestas, y sólo mientras no la haya entregado.

create or replace function public.cem_entrega_campos_del_docente()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') or auth.uid() is null
     or cem_is_staff() or cem_is_teacher() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.estado is distinct from 'en_progreso'::cem_entrega_estado
       or new.puntaje is not null or new.feedback is not null
       or new.calificado_por is not null or new.calificado_en is not null
       or new.entregado_en is not null or new.rubrica_puntos is not null
       or new.puntaje_objetivo is not null or new.peso_objetivo is not null
       or coalesce(new.tarde, false) or new.requiere_revision then
      raise exception 'La entrega empieza en blanco: la nota la pone el docente.' using errcode = '42501';
    end if;
    return new;
  end if;

  if (new.id, new.assessment_id, new.enrollment_id, new.intento, new.archivo_url, new.puntaje,
      new.estado, new.tarde, new.feedback, new.calificado_por, new.iniciado_en, new.entregado_en,
      new.calificado_en, new.puntaje_objetivo, new.peso_objetivo, new.requiere_revision,
      new.rubrica_puntos)
     is distinct from
     (old.id, old.assessment_id, old.enrollment_id, old.intento, old.archivo_url, old.puntaje,
      old.estado, old.tarde, old.feedback, old.calificado_por, old.iniciado_en, old.entregado_en,
      old.calificado_en, old.puntaje_objetivo, old.peso_objetivo, old.requiere_revision,
      old.rubrica_puntos) then
    raise exception 'De tu entrega sólo cambias tus respuestas: la nota la pone el docente.' using errcode = '42501';
  end if;
  if new.respuestas is distinct from old.respuestas and old.entregado_en is not null then
    raise exception 'Esa entrega ya está entregada: para corregirla, pide que te la reabran.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists cem_entrega_campos_del_docente_trg on public.cem_submissions;
create trigger cem_entrega_campos_del_docente_trg
  before insert or update on public.cem_submissions
  for each row execute function public.cem_entrega_campos_del_docente();

-- Sin sesión no se escribe en las entregas (la política ya lo cerraba: es por si
-- alguien la cambia un día).
revoke insert, update on public.cem_submissions from anon;
