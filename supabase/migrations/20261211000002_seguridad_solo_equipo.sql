-- Seguridad, punto 3 (docs/SEGURIDAD.md): emitir un diploma es cosa del equipo.
--
-- La auditoría del 11/12/2026 llamó a cada una de las 205 funciones que sólo
-- usan las pantallas del equipo, como estudiante y sin sesión
-- (pruebas/sql/seguridad-solo-equipo.sql). Todas se negaban o devolvían vacío
-- salvo una: issue_certificate, la que usa el generador para guardar cada
-- diploma. No comprobaba quién llamaba, y la podía ejecutar cualquier cuenta
-- con sesión —y una cuenta la crea cualquiera desde la web—. Con eso se
-- fabricaba un diploma con el nombre y el curso que se quisiera, y la página
-- pública de verificación lo daba por auténtico.
--
-- No hay rastro de que se usara: los 803 diplomas que había ese día los
-- emitió el equipo o el dueño del generador, todos dentro de un grupo.
--
-- El arreglo es el mismo que ya tenían sus vecinas (cert_lote_guardar,
-- delete_cert_template, list_cert_certificates…): cert_exigir_gestor() al
-- empezar. Deja pasar al servidor (sin sesión) y a quien gestiona
-- certificados; a los demás, 42501.

create or replace function public.issue_certificate(p_datos jsonb, p_entidad text, p_lote uuid,
  p_id uuid default null::uuid, p_plantilla text default null::text)
returns cert_certificates
language plpgsql security definer set search_path to 'public'
as $function$
declare
  r public.cert_certificates;
begin
  perform public.cert_exigir_gestor();
  insert into public.cert_certificates (id, datos, entidad_emisora, lote_id, created_by, plantilla_nombre)
  values (coalesce(p_id, gen_random_uuid()), coalesce(p_datos, '{}'::jsonb),
          coalesce(nullif(p_entidad,''), 'SEM'), p_lote, coalesce(auth.jwt() ->> 'email', 'sin-login'), p_plantilla)
  returning * into r;
  return r;
end;
$function$;

revoke all on function public.issue_certificate(jsonb, text, uuid, uuid, text) from public, anon;
grant execute on function public.issue_certificate(jsonb, text, uuid, uuid, text) to authenticated;
