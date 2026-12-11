/* Seguridad, punto 15: si alguien está probando la puerta, dirección se entera.
   Se corre en la base LOCAL desechable:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-alertas.sql
   Sin la migración 20261211000007 falla la primera: los intentos con la clave
   del banco equivocada están anotados, pero la alerta diaria no los enseña. */
\set QUIET on
\set ON_ERROR_STOP on
insert into auth.users (id, email) values ('c0000000-0000-4000-8000-0000000000b1', 'dir@example.com');
insert into cem_profiles (id, nombre, apellido, email, rol, activo)
values ('c0000000-0000-4000-8000-0000000000b1', 'Dir', 'Prueba', 'dir@example.com', 'admin', true)
on conflict (id) do update set rol = 'admin', activo = true;
-- Lo que dejan los intentos: tres claves del banco equivocadas el mismo día,
-- un cambio de claves de Stripe y un reclamo de certificado ajeno.
insert into cem_audit_events (accion, entidad, riesgo, detalle) values
  ('webhook_clave_invalida', 'bancaribe', 'alto', '{}'), ('webhook_clave_invalida', 'bancaribe', 'alto', '{}'),
  ('webhook_clave_invalida', 'bancaribe', 'alto', '{}'),
  ('stripe.configurado', 'cem_integraciones', 'alto', '{"modo":"real"}'),
  ('certificado.reclamo_rechazado', 'cert_certificates', 'alto', '{"motivo":"la cedula del perfil no coincide con la del certificado"}');

-- El webhook de Stripe anota firmas falsas, con tope.
select set_config('request.jwt.claims', '{"role":"service_role"}', false), set_config('request.jwt.claim.role', 'service_role', false) \g /dev/null
set role service_role;
do $$ declare i int; begin
  for i in 1..70 loop perform cem_seguridad_anotar_servidor('stripe.firma_invalida', '{"cuenta":"principal"}'); end loop;
end $$;
reset role;
do $$ declare n int; begin
  select count(*) into n from cem_audit_events where accion = 'stripe.firma_invalida';
  if n <> 50 then raise exception 'FALLA: se anotaron % firmas falsas (el tope es 50 por hora)', n; end if;
  raise notice '✓ las firmas falsas de Stripe se anotan, con tope: 70 golpes, 50 filas';
end $$;

select set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.role', 'authenticated', false),
       set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-0000000000b1', false) \g /dev/null
set role authenticated;
do $$ declare v text[]; begin
  begin
    perform cem_seguridad_anotar_servidor('stripe.firma_invalida', '{}');
    raise exception 'FALLA: una cuenta del navegador pudo anotar en la auditoría';
  exception when insufficient_privilege then null; end;
  select array_agg(tipo order by tipo) into v from cem_alertas_gobierno(7);
  if not ('clave_del_banco_equivocada' = any(v)) then raise exception 'FALLA: la alerta no enseña las claves del banco equivocadas (%)', v; end if;
  if not ('aviso_de_stripe_falso' = any(v)) then raise exception 'FALLA: la alerta no enseña los avisos falsos de Stripe (%)', v; end if;
  if not ('cobros_con_tarjeta_cambiados' = any(v)) then raise exception 'FALLA: la alerta no enseña el cambio de claves de Stripe (%)', v; end if;
  if not ('reclamo_de_certificado_rechazado' = any(v)) then raise exception 'FALLA: la alerta no enseña el reclamo rechazado (%)', v; end if;
  if (select count(*) from cem_alertas_gobierno(7) where tipo = 'clave_del_banco_equivocada') <> 1 then
    raise exception 'FALLA: tres intentos del mismo día deberían ser UNA alerta';
  end if;
  raise notice '✓ la alerta diaria enseña: clave del banco (una por día, con el número), Stripe falso, claves de Stripe cambiadas y reclamos ajenos';
end $$;
reset role;
