-- Las seis filas de prueba que nunca se pagaron, fuera.
--
-- El 14/11/2026, al comprobar en vivo la ayuda recurrente y el ACH, se
-- abrieron Checkouts reales de Stripe sin pagar. Quedaron seis filas
-- «iniciadas», anónimas y sin dinero detrás:
--   · SUS-000001, SUS-000002, SUS-000003: ayudas recurrentes de $3,99.
--   · DON-000023, DON-000024, DON-000025: donaciones de $1.000.
-- No salían en ningún total (sólo cuentan las confirmadas), pero ensuciaban la
-- lista del equipo con «Sin terminar el alta».
--
-- El dueño pidió que nada de donaciones o suscripciones se toque sin decir
-- antes qué filas. Éstas son exactamente esas seis, y sólo se borran si siguen
-- como quedaron: sin pagar, sin suscripción de Stripe, sin una sola línea en
-- el libro del fondo ni en la financiación de una beca. Si alguna cambió, se
-- queda donde está y el aviso dice cuántas se borraron de verdad.
-- No toca la auditoría ni los correos.

do $$
declare n_sus int; n_don int;
begin
  delete from public.cem_becas_suscripciones s
   where s.numero in (1, 2, 3)
     and s.estado = 'iniciada' and s.anonima and s.monto = 3.99
     and s.stripe_subscription is null and s.activada_en is null
     and not exists (select 1 from public.cem_becas_donaciones d where d.suscripcion_id = s.id);
  get diagnostics n_sus = row_count;

  delete from public.cem_becas_donaciones d
   where d.numero in (23, 24, 25)
     and d.estado = 'iniciada' and d.anonima and d.monto = 1000
     and d.confirmada_en is null and d.suscripcion_id is null
     and not exists (select 1 from public.cem_becas_fondo f where f.donacion_id = d.id)
     and not exists (select 1 from public.cem_becas_financiacion f where f.donacion_id = d.id);
  get diagnostics n_don = row_count;

  raise notice 'Limpieza de pruebas: % de 3 ayudas recurrentes y % de 3 donaciones borradas.', n_sus, n_don;
end $$;
