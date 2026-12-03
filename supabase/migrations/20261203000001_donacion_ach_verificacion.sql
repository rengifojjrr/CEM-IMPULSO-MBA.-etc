-- La donación de una vez por ACH cuando falta confirmar la cuenta bancaria.
--
-- Lo mismo que pasó con la ayuda recurrente (20261114000002), en las
-- donaciones de una vez: quien paga por ACH escribiendo su cuenta a mano no
-- paga todavía. Stripe le manda un depósito de prueba (1–2 días hábiles) y un
-- correo para confirmarlo; hasta entonces no se cobra nada, y tiene 10 días.
-- La plataforma la daba por «en camino» y su recibo decía «tarda unos días»,
-- sin decirle que le faltaba un paso suyo ni darle el enlace.
--
-- Ahora el webhook, al llegar el alta sin pagar, pregunta a Stripe por el pago
-- y, si espera el depósito, llama aquí con el enlace y la fecha. El recibo
-- enseña los pasos y el botón, y se le escribe una vez. Si no confirma, el
-- aviso de Stripe (async_payment_failed) sigue yendo a
-- cem_beca_donacion_fallida_servidor, cuyo correo —«no se completó, no se te
-- cobró nada»— ya sirve.

-- ═══ 1. LO QUE SE GUARDA ════════════════════════════════════════════════════

alter table public.cem_becas_donaciones
  add column if not exists verificar_url text,
  add column if not exists verificar_llegada date,
  add column if not exists verificar_tipo text;
comment on column public.cem_becas_donaciones.verificar_url is
  'Pago por ACH con la cuenta escrita a mano: el enlace de Stripe (payments.stripe.com) donde quien paga confirma el depósito de prueba. Sólo se enseña en su recibo, con su llave.';

-- ═══ 2. FALTA CONFIRMAR LA CUENTA ═══════════════════════════════════════════

create or replace function public.cem_beca_donacion_verificando_servidor(
  p_id uuid, p_session_id text, p_url text, p_llegada date, p_tipo text, p_cuenta text, p_email text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare d cem_becas_donaciones; n cem_becas_donaciones; v_en boolean;
        v_url text := nullif(btrim(coalesce(p_url, '')), '');
        v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
        v_hola text; v_cuando text; v_paso text; v_dato text; v_donde text; v_recibo text;
begin
  perform cem_becas_exigir_servidor();
  select * into d from cem_becas_donaciones where id = p_id for update;
  if d.id is null then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if coalesce(d.stripe_cuenta, '') is distinct from coalesce(p_cuenta, '') then
    return jsonb_build_object('ok', false, 'motivo', 'otra_cuenta');
  end if;
  if d.estado <> 'iniciada' then return jsonb_build_object('ok', true, 'estado', d.estado); end if;
  -- Sólo un enlace de Stripe: el recibo y el correo lo enseñan como botón.
  if v_url is not null and v_url !~ '^https://([a-z0-9-]+\.)*stripe\.com/' then v_url := null; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then v_email := null; end if;

  update cem_becas_donaciones
     set procesando_desde = coalesce(procesando_desde, now()),
         stripe_session_id = coalesce(stripe_session_id, p_session_id),
         verificar_url = coalesce(left(v_url, 500), verificar_url),
         verificar_llegada = coalesce(p_llegada, verificar_llegada),
         verificar_tipo = coalesce(nullif(left(btrim(coalesce(p_tipo, '')), 30), ''), verificar_tipo),
         donante_email = coalesce(donante_email, left(v_email, 120))
   where id = d.id
  returning * into n;

  -- El correo, una sola vez: la primera vez que se sabe (Stripe puede avisar
  -- dos veces del mismo alta).
  if d.verificar_url is null and d.verificar_tipo is null and d.verificar_llegada is null
     and n.donante_email is not null then
    v_en := n.idioma = 'en';
    v_hola := case when v_en then 'Hi ' || case when n.anonima then 'there' else split_part(btrim(n.donante_nombre), ' ', 1) end || ','
                   else 'Hola' || case when n.anonima then '' else ' ' || split_part(btrim(n.donante_nombre), ' ', 1) end || ':' end;
    v_cuando := case when n.verificar_llegada is null then case when v_en then 'In 1–2 business days' else 'En 1 o 2 días hábiles' end
                     when v_en then 'Around ' || cem_becas_dia_texto(n.verificar_llegada, 'en') || ','
                     else 'Hacia el ' || cem_becas_dia_texto(n.verificar_llegada, 'es') end;
    if n.verificar_tipo = 'amounts' then
      v_paso := case when v_en then format('%s you''ll see two small deposits from Stripe in your account (a few cents each), described as "ACCTVERIFY".', v_cuando)
                     else format('%s verás en tu cuenta dos depósitos pequeños de Stripe (unos centavos cada uno), con la descripción «ACCTVERIFY».', v_cuando) end;
      v_dato := case when v_en then 'those two amounts' else 'esas dos cantidades' end;
    else
      v_paso := case when v_en then format('%s you''ll see a $0.01 deposit from Stripe in your account. Its description has a 6-character code that starts with "SM".', v_cuando)
                     else format('%s verás en tu cuenta un depósito de 0,01 USD de Stripe. En la descripción del movimiento hay un código de 6 caracteres que empieza por «SM».', v_cuando) end;
      v_dato := case when v_en then 'that code' else 'ese código' end;
    end if;
    v_donde := coalesce(case when v_en then E' here:\n' else E' aquí:\n' end || n.verificar_url,
                        case when v_en then ' in the link of the email Stripe sends you.' else ' en el enlace del correo que te manda Stripe.' end);
    v_recibo := 'https://escuelacem.com/plataforma/recibo.html?r=' || n.recibo_clave;
    perform cem_becas_correo(n.donante_email,
      case when v_en then 'One step left for your gift to the scholarship fund'
           else 'Falta un paso para tu aporte al fondo de becas' end,
      case when v_en then format(E'%s\n\nThank you for your gift of %s to the CEM scholarship fund. One step is left before it is charged: because you typed in your account details, Stripe needs to confirm the account is yours.\n\n1. %s\n2. Enter %s%s\n\nYou have 10 days. Nothing is charged until then: once you confirm the account, the payment goes through and we''ll send you your receipt.\n\nYour receipt, to see how it''s going:\n%s',
             v_hola, cem_becas_usd(n.monto, 'en'), v_paso, v_dato, v_donde, v_recibo)
           else format(E'%s\n\nGracias por tu aporte de %s al fondo de becas del CEM. Falta un paso para que se cobre: como escribiste los datos de tu cuenta a mano, Stripe tiene que comprobar que es tuya.\n\n1. %s\n2. Escribe %s%s\n\nTienes 10 días. Hasta entonces no se te cobra nada: en cuanto confirmes la cuenta, el pago se procesa y te mandamos tu recibo.\n\nTu recibo, para ver en qué va:\n%s',
             v_hola, cem_becas_usd(n.monto, 'es'), v_paso, v_dato, v_donde, v_recibo) end,
      'donacion-verificar:' || n.id);
  end if;
  return jsonb_build_object('ok', true, 'verificando', true);
end $$;

-- ═══ 3. EL RECIBO PÚBLICO ═══════════════════════════════════════════════════
-- Lo de 20261114000001, y para una donación sin confirmar: si falta confirmar
-- la cuenta, el enlace de Stripe, cuándo llega el depósito y de qué tipo es.
create or replace function public.cem_beca_recibo(p_clave text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d cem_becas_donaciones; a cem_becas_ajustes; v_en boolean; v_producto text; v_verificando boolean;
begin
  if p_clave is null or length(p_clave) < 20 or length(p_clave) > 64 then
    return jsonb_build_object('hay', false);
  end if;
  select * into d from cem_becas_donaciones where recibo_clave = p_clave;
  if d.id is null then return jsonb_build_object('hay', false); end if;
  if d.estado <> 'confirmada' then
    v_verificando := d.estado = 'iniciada' and (d.verificar_url is not null or d.verificar_tipo is not null);
    return jsonb_build_object('hay', true, 'estado', d.estado, 'idioma', d.idioma,
                              'numero', cem_becas_numero('DON', d.numero),
                              'procesando', d.estado = 'iniciada' and d.procesando_desde is not null,
                              'verificando', v_verificando,
                              'verificar_url', case when v_verificando then d.verificar_url end,
                              'verificar_llegada', case when v_verificando then d.verificar_llegada end,
                              'verificar_tipo', case when v_verificando then d.verificar_tipo end);
  end if;
  select * into a from cem_becas_ajustes where id = 1;
  v_en := d.idioma = 'en';
  if d.suscripcion_id is not null then
    select s.producto into v_producto from cem_becas_suscripciones s where s.id = d.suscripcion_id;
  end if;
  return jsonb_build_object(
    'hay', true, 'estado', d.estado, 'idioma', d.idioma,
    'numero', cem_becas_numero('DON', d.numero),
    'fecha', d.fecha, 'monto', d.monto, 'moneda', d.moneda, 'metodo', d.metodo,
    'referencia', coalesce(d.stripe_payment_intent, d.referencia),
    'paquete', (select case when v_en then k.nombre_en else k.nombre_es end
                  from cem_becas_paquetes k where k.id = d.paquete_id),
    'anonima', d.anonima,
    'nombre', case when d.anonima then null else d.donante_nombre end,
    'organizacion', case when d.anonima then null else nullif(btrim(d.organizacion), '') end,
    'pais', nullif(btrim(d.donante_pais), ''),
    'con_correo', d.donante_email is not null,
    'recurrente', d.suscripcion_id is not null, 'producto', v_producto, 'periodo', d.periodo,
    'nota', case when v_en then a.texto_recibo_en else a.texto_recibo_es end);
end $$;

-- ═══ 4. QUIÉN PUEDE QUÉ ═════════════════════════════════════════════════════

revoke all on function public.cem_beca_donacion_verificando_servidor(uuid, text, text, date, text, text, text) from public, anon, authenticated;
grant execute on function public.cem_beca_donacion_verificando_servidor(uuid, text, text, date, text, text, text) to service_role;
comment on function public.cem_beca_donacion_verificando_servidor(uuid, text, text, date, text, text, text) is
  'Sólo el servidor (el webhook, al llegar el alta de una donación por ACH sin pagar): a quien paga le falta confirmar su cuenta con el depósito de prueba de Stripe. La deja «en camino», guarda el enlace y la fecha, y le escribe una vez.';
