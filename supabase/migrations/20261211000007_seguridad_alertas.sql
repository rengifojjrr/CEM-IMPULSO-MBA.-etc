-- Seguridad, punto 15 (docs/SEGURIDAD.md): si alguien está probando la puerta, enterarse.
--
-- Ya había auditoría (cem_audit_events) y una alerta diaria a dirección y
-- auditoría (cem_alertas_gobierno, cada mañana por pg_cron y en Auditoría):
-- pagos aprobados y anulados el mismo día, certificados de excepción,
-- cambios de la cuenta de cobro y de roles. Faltaban las señales de que
-- alguien está intentando entrar:
--   · el aviso del banco con la clave equivocada (ya se anotaba como
--     webhook_clave_invalida, pero no avisaba a nadie);
--   · avisos de pago que dicen venir de Stripe sin su firma (no se anotaban:
--     ahora los anota el webhook con cem_seguridad_anotar_servidor);
--   · cambios de las claves o del modo de los cobros con tarjeta;
--   · reclamar un certificado ajeno (lo anota 20261211000001).
-- Los intentos se agrupan por día. cem_alertas_gobierno parte de la versión
-- de 20260915000001, idéntica a la de producción (huella md5 comprobada).

create or replace function public.cem_alertas_gobierno(p_dias integer default 30)
returns table(clave text, tipo text, titulo text, detalle text, riesgo text,
              cuando timestamptz, actor text, entidad_id uuid, url text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not exists (
       select 1 from cem_profiles
        where id = auth.uid() and activo
          and rol in ('auditor','coordinador','admin','superadmin')) then
    raise exception 'Las alertas de gobierno son para dirección y auditoría.';
  end if;

  return query
  with desde as (select (now() - make_interval(days => greatest(p_dias, 1))) as t)

  select 'ida_vuelta:' || a.entidad_id::text,
         'pago_ida_y_vuelta',
         'Pago aprobado y anulado el mismo día',
         max(coalesce(n.detalle ->> 'motivo', 'Sin motivo escrito')),
         'alto', max(n.created_at),
         max(coalesce(n.actor_email, 'sistema')), a.entidad_id,
         'admin/pagos-verificar.html'
    from cem_audit_events a
    join cem_audit_events n
      on n.entidad_id = a.entidad_id and n.accion = 'pago_anulado'
     and n.created_at::date = a.created_at::date and n.created_at >= a.created_at
   where a.accion = 'pago_aprobado' and a.created_at >= (select t from desde)
     and coalesce(n.detalle ->> 'motivo', '') not like 'Prueba autom%'
   group by a.entidad_id

  union all

  select 'cert_exc:' || a.entidad_id::text,
         'certificado_con_excepcion',
         'Certificado emitido como excepción',
         coalesce(a.detalle ->> 'motivo_excepcion', 'Sin motivo escrito'),
         'alto', a.created_at,
         coalesce(a.actor_email, 'sistema'), a.entidad_id,
         'admin/certificados.html'
    from cem_audit_events a
   where a.accion = 'certificado_emitido_excepcion' and a.created_at >= (select t from desde)

  union all

  select 'destino:' || a.id::text,
         'destino_de_cobro_cambiado',
         'Cambió la cuenta de cobro de ' || coalesce(a.detalle ->> 'metodo', 'un método'),
         format('Antes: %s · Ahora: %s',
                coalesce(nullif(a.detalle ->> 'destino_antes', ''), '(vacío)'),
                coalesce(nullif(a.detalle ->> 'destino_ahora', ''), '(vacío)')),
         'alto', a.created_at,
         coalesce(a.actor_email, 'sistema'), a.entidad_id,
         'admin/formas-de-pago.html'
    from cem_audit_events a
   where a.accion = 'pago.destino_cambiado'
     and a.created_at >= (select t from desde)
     and (a.detalle ->> 'destino_antes') is distinct from (a.detalle ->> 'destino_ahora')

  union all

  select 'rol:' || a.id::text,
         'rol_cambiado',
         'Cambió el rol de ' || coalesce(a.detalle ->> 'email', 'una cuenta'),
         format('%s → %s', coalesce(a.detalle ->> 'de', '?'), coalesce(a.detalle ->> 'a', '?')),
         'alto', a.created_at,
         coalesce(a.actor_email, 'sistema'), a.entidad_id,
         'admin/usuarios.html'
    from cem_audit_events a
   where a.accion = 'rol_cambiado' and a.created_at >= (select t from desde)

  /* ── Seguridad, punto 15 (docs/SEGURIDAD.md): lo que hace ruido antes de
     que pase algo. Los intentos se agrupan por día: cien golpes a la puerta
     son UNA alerta con el número, no cien. */
  union all

  select 'banco_clave:' || a.created_at::date::text,
         'clave_del_banco_equivocada',
         'Intentos con una clave equivocada en el aviso del banco',
         format('%s intento(s) ese día. El banco acierta siempre: si no es una prueba vuestra, alguien está probando claves.', count(*)),
         'alto', max(a.created_at), 'sin sesión', null::uuid,
         'admin/auditoria.html'
    from cem_audit_events a
   where a.accion = 'webhook_clave_invalida' and a.created_at >= (select t from desde)
   group by a.created_at::date

  union all

  select 'stripe_firma:' || a.created_at::date::text,
         'aviso_de_stripe_falso',
         'Avisos de pago que no firmó Stripe',
         format('%s aviso(s) rechazados ese día por firma inválida. Si cambiasteis el secreto del webhook, es eso; si no, alguien intenta hacerse pasar por Stripe.', count(*)),
         'alto', max(a.created_at), 'sin sesión', null::uuid,
         'admin/auditoria.html'
    from cem_audit_events a
   where a.accion = 'stripe.firma_invalida' and a.created_at >= (select t from desde)
   group by a.created_at::date

  union all

  select 'stripe_cfg:' || a.id::text,
         'cobros_con_tarjeta_cambiados',
         'Se cambiaron las claves o el modo de los cobros con tarjeta',
         format('Modo: %s', coalesce(a.detalle ->> 'modo', '?')),
         'alto', a.created_at,
         coalesce(a.actor_email, 'sistema'), a.entidad_id,
         'admin/auditoria.html'
    from cem_audit_events a
   where a.accion in ('stripe.configurado', 'stripe.desconectado') and a.created_at >= (select t from desde)

  union all

  select 'reclamo:' || a.id::text,
         'reclamo_de_certificado_rechazado',
         'Alguien intentó enlazar un certificado que no es suyo',
         coalesce(a.detalle ->> 'motivo', 'Sin motivo'),
         'alto', a.created_at,
         coalesce(a.actor_email, 'sistema'), a.entidad_id,
         'admin/auditoria.html'
    from cem_audit_events a
   where a.accion = 'certificado.reclamo_rechazado' and a.created_at >= (select t from desde)

  order by 6 desc;
end $$;

-- Para que el servidor (el webhook de Stripe, sin sesión) anote un intento
-- fallido. Sólo las acciones de la lista, y como mucho cincuenta por hora
-- cada una: alguien golpeando la puerta no puede llenar la tabla.
create or replace function public.cem_seguridad_anotar_servidor(p_accion text, p_detalle jsonb default '{}'::jsonb)
returns boolean language plpgsql volatile security definer set search_path = public as $$
begin
  perform cem_becas_exigir_servidor();
  if p_accion not in ('stripe.firma_invalida') then
    raise exception 'Esa acción no se anota por aquí.';
  end if;
  if (select count(*) from cem_audit_events
       where accion = p_accion and created_at > now() - interval '1 hour') >= 50 then
    return false;
  end if;
  insert into cem_audit_events (actor_id, actor_email, accion, entidad, riesgo, detalle)
  values (null, null, p_accion, 'seguridad', 'alto', coalesce(p_detalle, '{}'::jsonb));
  return true;
end $$;

revoke all on function public.cem_seguridad_anotar_servidor(text, jsonb) from public, anon, authenticated;
grant execute on function public.cem_seguridad_anotar_servidor(text, jsonb) to service_role;
