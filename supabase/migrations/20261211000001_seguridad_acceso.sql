-- Seguridad, puntos 1 y 2 (docs/SEGURIDAD.md): de quién son los datos y quién
-- decide sobre ellos.
--
-- Tres agujeros que encontró la auditoría del 11/12/2026, ninguno usado (0
-- reclamos y 0 perfiles verificados en la base ese día):
--
-- 1. Cada cuenta puede editar su fila de cem_profiles (cem_profiles_update_own)
--    y el permiso de columna incluye documento_verificado_en, email y
--    created_at. Una persona podía marcarse a sí misma «documento verificado»
--    o cambiar el correo al que le llegan los avisos y los recibos. El rol y
--    «activo» ya estaban guardados por cem_bloquear_cambio_rol_no_admin.
--    → Esas tres columnas sólo las cambian el equipo y el servidor.
--
-- 2. Reclamar certificados (cem_reclamar_certificados) pedía el código del
--    certificado y, si el perfil no tenía documento, le copiaba el del
--    certificado y lo daba por verificado. Pero el código no es secreto: va en
--    el QR y en el enlace que la gente comparte para que la verifiquen, y la
--    página pública enseña el nombre y la cédula. Con el enlace de otra
--    persona, cualquiera podía enlazarse sus diplomas y enseñarlos en su
--    perfil público como propios.
--    → Para reclamar hace falta el documento verificado por el equipo (la foto
--      de la cédula, cem_identidad aprobado) y que su número coincida con el
--      del certificado. Y una vez verificado, el nombre y el documento quedan
--      bajo llave como ya pasaba con quien tenía certificados.
--
-- 3. Los anuncios (cem_announcements) los leía cualquier cuenta, todos: los
--    dirigidos sólo a profesores o al equipo administrativo, los de otros
--    cursos y los borradores. Hoy no hay ninguno, y por eso es el momento.
--    → El equipo los ve todos; los demás, los enviados que van para todos o
--      para estudiantes, de su curso o su cohorte.

-- ═══ 1. Columnas del perfil que no son de quien lo edita ═══════════════════

-- Va SIN security definer a propósito: así current_user dice quién escribe.
-- Desde el navegador es «authenticated»; dentro de una función de la casa
-- (security definer, como la de reclamar certificados) es su dueño, y esas
-- funciones ya comprueban por su cuenta lo que dejan cambiar.
create or replace function public.cem_perfil_campos_del_equipo()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Sin sesión es el servidor (o la propia autenticación); el equipo corrige.
  if current_user not in ('authenticated', 'anon') or auth.uid() is null or cem_is_staff() then
    return new;
  end if;
  if new.documento_verificado_en is distinct from old.documento_verificado_en then
    raise exception 'La verificación del documento la hace el equipo.' using errcode = '42501';
  end if;
  if new.email is distinct from old.email then
    raise exception 'El correo de la cuenta no se cambia desde aquí. Escríbenos y lo cambiamos.' using errcode = '42501';
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception 'La fecha de alta no se puede cambiar.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists cem_perfil_campos_del_equipo_trg on public.cem_profiles;
create trigger cem_perfil_campos_del_equipo_trg
  before update of documento_verificado_en, email, created_at on public.cem_profiles
  for each row execute function public.cem_perfil_campos_del_equipo();

-- ═══ 2. El nombre y el documento, bajo llave también cuando están verificados

create or replace function public.cem_perfil_nombre_bajo_llave()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- El equipo sí puede corregirlo: para eso están las solicitudes que aprueba.
  if cem_is_staff() then return new; end if;

  if (new.nombre, new.apellido, new.documento, new.documento_tipo)
     is distinct from (old.nombre, old.apellido, old.documento, old.documento_tipo)
     and (exists (select 1 from cem_certificates where profile_id = old.id)
          or old.documento_verificado_en is not null
          or exists (select 1 from cem_identidad i where i.profile_id = old.id and i.estado = 'aprobado')) then
    raise exception 'Tu nombre y tu documento ya están verificados o tienes certificados emitidos: el cambio pasa por aprobación. Pídelo desde Mis datos.'
      using errcode = '42501';
  end if;
  return new;
end $$;

-- ═══ 3. Reclamar certificados: con el documento verificado ═════════════════

create or replace function public.cem_reclamar_certificados(p_codigo text)
returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare
  v_perfil uuid := auth.uid();
  v_id     uuid;
  c        cert_certificates;
  v_ced    text;
  v_doc    text;
  v_cuantos integer;
  v_insignias integer;
begin
  if v_perfil is null then
    raise exception 'Entra a tu cuenta para reclamar tus certificados.' using errcode = '42501';
  end if;
  /* El código del QR es un identificador; si lo pegan entero como enlace, se
     saca de ahí. La gente copia el enlace más veces que el código. */
  v_id := nullif(substring(coalesce(p_codigo, '') from
            '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'), '')::uuid;
  if v_id is null then
    raise exception 'Ese no parece el código de un certificado. Está debajo del QR, y también en el enlace que abre al escanearlo.';
  end if;
  /* El código no basta: va en el QR y en el enlace que la gente comparte, y la
     página pública enseña el nombre y la cédula. Lo que prueba que es tuyo es
     tu documento, revisado por el equipo con la foto. */
  if not exists (select 1 from cem_identidad i where i.profile_id = v_perfil and i.estado = 'aprobado') then
    raise exception 'Para enlazar certificados, primero verifica tu documento: en Mis datos, sube la foto de tu cédula. Cuando el equipo la apruebe, vuelve aquí con el código.'
      using errcode = '42501';
  end if;
  select * into c from cert_certificates where id = v_id;
  if c.id is null then
    raise exception 'No encontramos ningún certificado con ese código.' using errcode = '42704';
  end if;
  if c.estado <> 'vigente' then
    raise exception 'Ese certificado no está vigente, así que no sirve para comprobar tu identidad. Escríbenos y lo revisamos.';
  end if;
  v_ced := regexp_replace(coalesce(c.datos->>'cedula', ''), '[^0-9]', '', 'g');
  if v_ced = '' then
    raise exception 'Ese certificado no tiene cédula registrada, así que no podemos comprobar que sea tuyo. Escríbenos y lo resolvemos a mano.';
  end if;
  select regexp_replace(coalesce(documento, ''), '[^0-9]', '', 'g')
    into v_doc from cem_profiles where id = v_perfil;
  if v_doc = '' or v_doc <> v_ced then
    insert into cem_audit_events (actor_id, actor_email, accion, entidad, entidad_id, riesgo, detalle)
    select v_perfil, (select email from cem_profiles where id = v_perfil),
           'certificado.reclamo_rechazado', 'cert_certificates', c.id, 'alto',
           jsonb_build_object('motivo', case when v_doc = '' then 'el perfil no tiene documento'
                                             else 'la cedula del perfil no coincide con la del certificado' end);
    raise exception 'Ese certificado está a nombre de otra cédula. Si es tuyo y la que pusiste al registrarte está mal, escríbenos.';
  end if;
  update cem_profiles set documento_verificado_en = coalesce(documento_verificado_en, now())
   where id = v_perfil;
  select count(*) into v_cuantos from cert_certificates x
   where x.estado = 'vigente'
     and regexp_replace(coalesce(x.datos->>'cedula', ''), '[^0-9]', '', 'g') = v_ced;
  insert into cem_audit_events (actor_id, actor_email, accion, entidad, entidad_id, riesgo, detalle)
  select v_perfil, (select email from cem_profiles where id = v_perfil),
         'certificado.reclamado', 'cert_certificates', c.id, 'medio',
         jsonb_build_object('certificados', v_cuantos, 'nombre_en_certificado', c.datos->>'Nombre');
  /* Y se le da lo que le toque de una vez, sin esperar a la próxima pasada. */
  v_insignias := cem_evaluar_insignias(v_perfil);
  return jsonb_build_object('ok', true, 'certificados', v_cuantos,
    'nombre', c.datos->>'Nombre', 'insignias', v_insignias);
end $$;

-- ═══ 4. Los anuncios, para quien van ═══════════════════════════════════════

drop policy if exists cem_ann_read on public.cem_announcements;
create policy cem_ann_read on public.cem_announcements for select to authenticated
using (
  cem_can_read_all()
  or (estado = 'enviado'
      and coalesce(audiencia, 'todos') in ('todos', 'estudiantes')
      and (course_id is null or exists (select 1 from cem_enrollments e
                                         where e.course_id = cem_announcements.course_id
                                           and e.profile_id = (select auth.uid())))
      and (cohort_id is null or cem_esta_en_cohorte(cohort_id)))
);
