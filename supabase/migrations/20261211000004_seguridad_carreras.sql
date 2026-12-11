-- Seguridad, punto 8 (docs/SEGURIDAD.md): lo que se reparte una vez, una vez.
--
-- Dos sitios leían y luego escribían sin cerrar la fila en medio, así que dos
-- peticiones a la vez pasaban las dos la comprobación:
--   · cem_campana_pedir: con una promoción con cupo (los primeros N), contaba
--     cuántos códigos se habían dado y, si quedaba sitio, daba otro. Cincuenta
--     peticiones a la vez con correos distintos podían pasar todas del cupo.
--   · cem_premio_canjear: miraba si el código estaba vigente y lo canjeaba.
--     Dos canjes a la vez del mismo código lo daban dos veces.
--   · cem_aprobar_pago, cem_aprobar_pago_multi y cem_anular_pago: leían el
--     pago y la cuota, calculaban el saldo nuevo y lo escribían. Dos personas
--     de cobranza aprobando el mismo pago a la vez lo restaban dos veces de la
--     cuota (y la podían dar por pagada con la mitad); aprobar y anular a la
--     vez dejaba el saldo de cualquiera de las dos.
-- Todas cierran ahora la fila con FOR UPDATE: la segunda petición espera a
-- que termine la primera y entonces ve el cupo lleno, el código ya canjeado o
-- el pago ya aprobado. El resto de cada función es exactamente el de su última
-- migración, idéntico al de producción (huellas md5 comprobadas el 11/12/2026).
--
-- Lo demás que reparte algo ya era atómico: el webhook de Stripe rechaza la
-- referencia repetida, la tasa manual va con «on conflict», otorgar una beca
-- cierra la solicitud con FOR UPDATE, y el código de descuento de un curso no
-- tiene tope que se pueda pasar.

create or replace function public.cem_campana_pedir(
  p_codigo text, p_email text, p_nombre text default null,
  p_telefono text default null, p_referido text default null,
  p_origen text default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare
  c        cem_campanas;
  v_email  text := nullif(lower(left(btrim(coalesce(p_email, '')), 200)), '');
  v_nombre text := nullif(left(btrim(coalesce(p_nombre, '')), 120), '');
  v_tel    text := nullif(left(btrim(coalesce(p_telefono, '')), 40), '');
  v_lead   uuid;
  v_dados  integer;
  v_ref    uuid;
  v_ya     cem_premios;
  v_cod    text;
begin
  /* FOR UPDATE: dos peticiones a la vez de la misma campaña esperan su turno.
     Sin esto, con cupo, las dos contaban «quedan 1» y las dos se daban. */
  select * into c from cem_campanas where codigo = lower(btrim(p_codigo)) for update;
  if c.id is null then
    raise exception 'Esa promoción no existe.' using errcode = '42704';
  end if;
  if not c.activa then
    raise exception 'Esta promoción ya no está activa.' using errcode = '42704';
  end if;
  if c.empieza_en is not null and c.empieza_en > now() then
    raise exception 'Esta promoción todavía no ha empezado.' using errcode = '42704';
  end if;
  if c.termina_en is not null and c.termina_en <= now() then
    raise exception 'Esta promoción ya terminó.' using errcode = '42704';
  end if;
  if v_email is null then raise exception 'Hace falta tu correo: es a donde te mandamos el código.'; end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$' then
    raise exception 'Ese correo no parece una dirección válida.';
  end if;

  /* Si ya lo pidió, se le devuelve EL MISMO, no uno nuevo. Perder el correo y
     volver a pedirlo es normal; dar dos códigos por eso, no. */
  select * into v_ya from cem_premios
   where campana_id = c.id and lower(btrim(email)) = v_email;
  if v_ya.id is not null then
    return jsonb_build_object('ok', true, 'repetido', true, 'codigo', v_ya.codigo,
      'estado', v_ya.estado, 'caduca_en', v_ya.caduca_en,
      'premio_tipo', c.premio_tipo, 'premio_valor', c.premio_valor,
      'premio_texto', c.premio_texto, 'gracias', c.gracias);
  end if;

  if c.cupo is not null then
    select count(*) into v_dados from cem_premios
     where campana_id = c.id and estado <> 'anulado';
    if v_dados >= c.cupo then
      raise exception 'Se acabaron las plazas de esta promoción.' using errcode = '42704';
    end if;
  end if;

  /* Quien refirió, si lo hay. Un código que no existe no es un error: se
     entrega el premio igual y sin referidor. Castigar a quien tecleó mal el
     código de un amigo sería castigar a la persona equivocada. */
  if nullif(btrim(coalesce(p_referido, '')), '') is not null then
    select id into v_ref from cem_premios
     where codigo = upper(btrim(p_referido)) and estado <> 'anulado';
  end if;

  select id into v_lead from cem_leads where lower(btrim(email)) = v_email limit 1;
  if v_lead is null then
    insert into cem_leads (nombre, email, telefono, interes, course_id, origen)
    values (coalesce(v_nombre, 'Sin nombre'), v_email, v_tel, c.nombre, c.course_id,
            coalesce(nullif(left(btrim(coalesce(p_origen,'')), 120), ''), 'campana:' || c.codigo))
    returning id into v_lead;
  else
    update cem_leads set
      telefono = coalesce(telefono, v_tel),
      nombre = case when coalesce(btrim(nombre), '') = '' then coalesce(v_nombre, nombre) else nombre end
     where id = v_lead;
  end if;

  loop
    v_cod := cem_codigo_legible(c.codigo, 5);
    exit when not exists (select 1 from cem_premios where codigo = v_cod);
  end loop;

  insert into cem_premios (campana_id, codigo, lead_id, email, referido_por, caduca_en)
  values (c.id, v_cod, v_lead, v_email, v_ref, c.termina_en);

  return jsonb_build_object('ok', true, 'repetido', false, 'codigo', v_cod,
    'estado', 'vigente', 'caduca_en', c.termina_en,
    'premio_tipo', c.premio_tipo, 'premio_valor', c.premio_valor,
    'premio_texto', c.premio_texto,
    'gracias', coalesce(nullif(btrim(coalesce(c.gracias, '')), ''),
      'Guarda este código: es el tuyo y se usa una sola vez.'));
end $$;

create or replace function public.cem_premio_canjear(p_codigo text, p_nota text default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare p cem_premios; c cem_campanas;
begin
  if not cem_is_staff() then
    raise exception 'Sólo el equipo puede canjear un premio.' using errcode = '42501';
  end if;
  /* FOR UPDATE: el mismo código canjeado dos veces a la vez —dos cajas, dos
     pestañas— leía «vigente» en las dos y se daba dos veces. */
  select * into p from cem_premios where codigo = upper(btrim(p_codigo)) for update;
  if p.id is null then raise exception 'Ese código no existe.'; end if;
  if p.estado = 'canjeado' then
    raise exception 'Ese código ya se canjeó el %.', to_char(p.canjeado_en, 'DD/MM/YYYY');
  end if;
  if p.estado = 'anulado' then raise exception 'Ese código fue anulado.'; end if;
  if p.caduca_en is not null and p.caduca_en <= now() then
    raise exception 'Ese código caducó el %.', to_char(p.caduca_en, 'DD/MM/YYYY');
  end if;
  select * into c from cem_campanas where id = p.campana_id;

  update cem_premios set estado = 'canjeado', canjeado_en = now(),
    canjeado_por = auth.uid(), nota = nullif(btrim(coalesce(p_nota,'')),'')
   where id = p.id;

  insert into cem_audit_events (actor_id, actor_email, accion, entidad, entidad_id, riesgo, detalle)
  select auth.uid(), (select email from cem_profiles where id = auth.uid()),
         'premio.canjeado', 'cem_premios', p.id, 'medio',
         jsonb_build_object('codigo', p.codigo, 'campana', c.nombre,
                            'premio', c.premio_tipo || ' ' || coalesce(c.premio_valor::text, ''),
                            'email', p.email);

  return jsonb_build_object('ok', true, 'codigo', p.codigo, 'campana', c.nombre,
    'premio_tipo', c.premio_tipo, 'premio_valor', c.premio_valor,
    'premio_texto', c.premio_texto, 'email', p.email);
end $$;

CREATE OR REPLACE FUNCTION public.cem_aprobar_pago(p_payment_id uuid, p_nota text DEFAULT NULL::text)
 RETURNS cem_payments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pago public.cem_payments;
  v_cuota public.cem_installments;
  v_saldo_nuevo numeric;
begin
  if not (public.cem_puede_cobranza() or public.cem_es_servidor()) then
    raise exception 'Sólo el personal de cobranza puede aprobar un pago.';
  end if;
  select * into v_pago from public.cem_payments where id = p_payment_id for update;
  if v_pago.id is null then raise exception 'Ese pago no existe.'; end if;
  if v_pago.estado = 'confirmado' then
    raise exception 'Ese pago ya estaba aprobado.';
  end if;

  update public.cem_payments
     set estado = 'confirmado', conciliado = true,
         nota = coalesce(nullif(btrim(coalesce(p_nota,'')), ''), nota)
   where id = p_payment_id
   returning * into v_pago;

  if v_pago.installment_id is not null then
    select * into v_cuota from public.cem_installments where id = v_pago.installment_id for update;
    -- se descuenta el importe ya convertido a la moneda de la cuota
    v_saldo_nuevo := round(coalesce(v_cuota.saldo, v_cuota.monto) - coalesce(v_pago.monto_base, v_pago.monto), 2);
    update public.cem_installments
       set saldo = greatest(v_saldo_nuevo, 0),
           estado = case when v_saldo_nuevo <= 0.01 then 'pagada'::public.cem_cuota_estado
                         else 'parcial'::public.cem_cuota_estado end
     where id = v_cuota.id;
  end if;

  insert into public.cem_audit_events (accion, entidad, entidad_id, riesgo, detalle)
  values ('pago_aprobado', 'cem_payments', p_payment_id, 'medio',
          jsonb_build_object('referencia', v_pago.referencia, 'monto', v_pago.monto, 'moneda', v_pago.moneda));

  return v_pago;
end; $function$;

CREATE OR REPLACE FUNCTION public.cem_aprobar_pago_multi(p_payment_id uuid, p_nota text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pago public.cem_payments;
  v_restante numeric;
  v_aplicado jsonb := '[]'::jsonb;
  c record;
  v_aplica numeric;
  v_saldo_actual numeric;
begin
  if not public.cem_puede_cobranza() then
    raise exception 'Sólo el personal de cobranza puede aprobar un pago.';
  end if;
  select * into v_pago from public.cem_payments where id = p_payment_id for update;
  if v_pago.id is null then raise exception 'Ese pago no existe.'; end if;
  if v_pago.estado = 'confirmado' then raise exception 'Ese pago ya estaba aprobado.'; end if;

  v_restante := coalesce(v_pago.monto_base, v_pago.monto);

  for c in
    select * from public.cem_installments
     where enrollment_id = v_pago.enrollment_id
       and estado in ('pendiente','vencida','parcial')
     order by numero
  loop
    exit when v_restante <= 0.01;
    v_saldo_actual := coalesce(c.saldo, c.monto);
    v_aplica := least(v_restante, v_saldo_actual);
    update public.cem_installments
       set saldo = round(v_saldo_actual - v_aplica, 2),
           estado = case when round(v_saldo_actual - v_aplica, 2) <= 0.01
                         then 'pagada'::public.cem_cuota_estado
                         else 'parcial'::public.cem_cuota_estado end
     where id = c.id;
    v_aplicado := v_aplicado || jsonb_build_object('cuota', c.numero, 'aplicado', v_aplica);
    v_restante := round(v_restante - v_aplica, 2);
  end loop;

  update public.cem_payments
     set estado = 'confirmado', conciliado = true,
         nota = coalesce(nullif(btrim(coalesce(p_nota,'')), ''), nota)
   where id = p_payment_id;

  insert into public.cem_audit_events (accion, entidad, entidad_id, riesgo, detalle)
  values ('pago_aprobado_multi', 'cem_payments', p_payment_id, 'medio',
          jsonb_build_object('referencia', v_pago.referencia, 'aplicado_a', v_aplicado, 'sobrante', v_restante));

  return jsonb_build_object('aplicado_a', v_aplicado, 'sobrante', v_restante);
end; $function$;

CREATE OR REPLACE FUNCTION public.cem_anular_pago(p_payment_id uuid, p_motivo text)
 RETURNS cem_payments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pago public.cem_payments;
  v_cuota public.cem_installments;
  v_saldo numeric;
  v_ins public.cem_enrollments;
  v_sol uuid;
begin
  if not public.cem_puede_cobranza() then
    raise exception 'Sólo el personal de cobranza puede anular un pago.';
  end if;
  if coalesce(btrim(p_motivo), '') = '' then
    raise exception 'Hay que dejar por escrito por qué se anula el pago.';
  end if;
  select * into v_pago from public.cem_payments where id = p_payment_id for update;
  if v_pago.id is null then raise exception 'Ese pago no existe.'; end if;
  if v_pago.estado = 'anulado' then raise exception 'Ese pago ya estaba anulado.'; end if;

  if v_pago.estado = 'confirmado' and v_pago.installment_id is not null then
    select * into v_cuota from public.cem_installments where id = v_pago.installment_id for update;
    v_saldo := round(coalesce(v_cuota.saldo, 0) + coalesce(v_pago.monto_base, v_pago.monto), 2);
    update public.cem_installments
       set saldo = least(v_saldo, v_cuota.monto),
           estado = case when v_saldo >= v_cuota.monto - 0.01 then 'pendiente'::public.cem_cuota_estado
                         else 'parcial'::public.cem_cuota_estado end
     where id = v_cuota.id;
  end if;

  update public.cem_payments
     set estado = 'anulado', conciliado = false, nota = 'Anulado: ' || btrim(p_motivo)
   where id = p_payment_id
   returning * into v_pago;

  insert into public.cem_audit_events (accion, entidad, entidad_id, riesgo, detalle)
  values ('pago_anulado', 'cem_payments', p_payment_id, 'alto',
          jsonb_build_object('referencia', v_pago.referencia, 'monto', v_pago.monto, 'motivo', btrim(p_motivo)));

  /* Lo que ese pago abrió, se cierra. Aprobar el primer pago de una pendiente
     la deja activa (cem_tg_activar_al_pagar), y una activa abre el aula
     siempre: sin esto, anular —o «Deshacer» en Verificar pagos— devolvía el
     saldo y dejaba el aula abierta.

     Sólo si la auditoría dice que fue ESE pago el que la activó, si no le
     queda otro pago confirmado y si cuesta algo. Una activada a mano, por beca
     o por otro pago no se toca, ni una finalizada, suspendida o cancelada. */
  if v_pago.enrollment_id is not null
     and exists (select 1 from public.cem_audit_events a
                  where a.accion = 'inscripcion_activada_por_pago'
                    and a.entidad_id = v_pago.enrollment_id
                    and a.detalle ->> 'pago' = v_pago.id::text)
     and not exists (select 1 from public.cem_payments p
                      where p.enrollment_id = v_pago.enrollment_id and p.estado = 'confirmado') then
    select * into v_ins from public.cem_enrollments where id = v_pago.enrollment_id for update;
    if coalesce(v_ins.precio_final, 0) > 0 then
      if v_ins.estado = 'activa' then
        update public.cem_enrollments set estado = 'pendiente' where id = v_ins.id;
        insert into public.cem_audit_events (actor_id, accion, entidad, entidad_id, riesgo, detalle)
        values (auth.uid(), 'inscripcion_cerrada_por_anulacion', 'cem_enrollments', v_ins.id, 'alto',
                jsonb_build_object('pago', v_pago.id, 'estaba', 'activa', 'motivo', btrim(p_motivo)));
      elsif v_ins.estado = 'congelada' then
        /* En pausa: no se le cambia el estado, pero la pausa apunta a qué
           volver (datos.estado_previo, 20261108000004). Si dice «activa» por
           este pago, reactivarla la reabriría sin ninguno. */
        select s.id into v_sol from public.cem_solicitudes_inscripcion s
         where s.enrollment_id = v_ins.id and s.tipo = 'congelamiento' and s.estado = 'aprobada'
         order by s.resuelto_en desc nulls last, s.created_at desc
         limit 1;
        if v_sol is not null then
          update public.cem_solicitudes_inscripcion
             set datos = coalesce(datos, '{}'::jsonb) || jsonb_build_object('estado_previo', 'pendiente')
           where id = v_sol and coalesce(datos ->> 'estado_previo', '') = 'activa';
          if found then
            insert into public.cem_audit_events (actor_id, accion, entidad, entidad_id, riesgo, detalle)
            values (auth.uid(), 'inscripcion_cerrada_por_anulacion', 'cem_enrollments', v_ins.id, 'alto',
                    jsonb_build_object('pago', v_pago.id, 'estaba', 'congelada', 'solicitud', v_sol,
                                       'motivo', btrim(p_motivo)));
          end if;
        end if;
      end if;
    end if;
  end if;

  return v_pago;
end; $function$;
