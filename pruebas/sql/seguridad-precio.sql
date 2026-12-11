/* Seguridad, punto 6, la parte que vive en la base: el importe de una donación.
   Se corre en la base LOCAL desechable:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-precio.sql
   La función de borde (cem-donar) le pasa a la base el «otro monto» que eligió
   la persona; es la base la que pone los límites, y con un paquete, el precio.
   La parte de las funciones de borde está en pruebas/simuladas/precio-del-servidor.ts. */
\set QUIET on
\set ON_ERROR_STOP on
select set_config('request.jwt.claims', '{"role":"service_role"}', false),
       set_config('request.jwt.claim.role', 'service_role', false) \g /dev/null
set role service_role;
do $$
declare
  v_paq uuid;
  d jsonb;
  v_monto numeric;
begin
  insert into cem_becas_paquetes (monto, nombre_es, nombre_en) values (250, 'Una matrícula', 'One enrollment')
  returning id into v_paq;

  -- Con un paquete, el monto que venga con él no cuenta: manda el paquete.
  d := to_jsonb(cem_beca_donacion_abrir(p_paquete_id => v_paq, p_monto => 0.01, p_nombre => 'Prueba',
         p_email => 'p1@pruebas.local', p_ip => '198.51.100.1'));
  select monto into v_monto from cem_becas_donaciones where id = (d->>'donacion_id')::uuid;
  if v_monto <> 250 then raise exception 'FALLA: el paquete de 250 se abrió por %', v_monto; end if;
  raise notice '✓ con un paquete, el importe es el del paquete aunque la petición diga 0,01';

  -- Sin paquete, ni por debajo del mínimo ni por encima del máximo.
  begin
    perform cem_beca_donacion_abrir(p_paquete_id => null, p_monto => 0.01, p_nombre => 'Prueba',
      p_email => 'p2@pruebas.local', p_ip => '198.51.100.2');
    raise exception 'FALLA: se abrió una donación de 0,01 (el mínimo existe para frenar a quien prueba tarjetas robadas)';
  exception when raise_exception then
    if sqlerrm like 'FALLA:%' then raise; end if;
  end;
  begin
    perform cem_beca_donacion_abrir(p_paquete_id => null, p_monto => 9999999, p_nombre => 'Prueba',
      p_email => 'p3@pruebas.local', p_ip => '198.51.100.3');
    raise exception 'FALLA: se abrió una donación de 9.999.999 (por encima del máximo)';
  exception when raise_exception then
    if sqlerrm like 'FALLA:%' then raise; end if;
  end;
  raise notice '✓ el «otro monto» respeta el mínimo y el máximo de los ajustes';

  -- Y un importe con más decimales de los que existen se redondea en la base.
  d := to_jsonb(cem_beca_donacion_abrir(p_paquete_id => null, p_monto => 40.004, p_nombre => 'Prueba',
         p_email => 'p4@pruebas.local', p_ip => '198.51.100.4'));
  select monto into v_monto from cem_becas_donaciones where id = (d->>'donacion_id')::uuid;
  if v_monto <> 40 then raise exception 'FALLA: 40,004 quedó como %', v_monto; end if;
  raise notice '✓ los céntimos los redondea la base, una sola vez';
end $$;
reset role;
