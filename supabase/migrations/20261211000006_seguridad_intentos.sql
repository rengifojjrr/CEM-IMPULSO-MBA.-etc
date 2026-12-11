-- Seguridad, punto 9 (docs/SEGURIDAD.md): ningún código se puede probar sin fin.
--
-- Lo que ya tenía freno (cem_rate_limit_consumir): dejar contacto, pedir una
-- beca, abrir una donación, el aviso del banco, las visitas. Lo que no, y se
-- llama sin cuenta:
--   · cem_premio_comprobar: dice si un código de premio existe y qué da.
--     Probar en volumen era encontrar premios ajenos.
--   · cem_campana_pedir: manda un correo con un código a la dirección que se
--     escriba. Sin tope, servía para llenarle el buzón a cualquiera.
--   · cem_formulario_enviar: los formularios de prerregistro.
-- El origen sale de cem_becas_ip() (la primera dirección de x-forwarded-for),
-- como en las donaciones. Los inicios de sesión y la recuperación de la
-- contraseña los frena Supabase Auth, y los enlaces de invitación, de recibo y
-- de compra llevan claves imposibles de adivinar (32 bytes o un uuid).
--
-- cem_campana_pedir parte de la versión de 20261211000004 (la del FOR UPDATE)
-- y cem_formulario_enviar de la de 20260902000001, idéntica a la de producción.
-- cem_premio_comprobar pasa de sql a plpgsql para poder frenar: devuelve lo
-- mismo que antes.

create or replace function public.cem_premio_comprobar(p_codigo text)
returns jsonb language plpgsql volatile security definer set search_path to 'public'
as $$
declare v jsonb; v_equipo boolean := cem_is_staff();
begin
  /* Los códigos son el prefijo de la campaña y cinco letras: unos 28 millones
     de combinaciones. Sin tope, esta función contestaba a cualquiera, sin
     cuenta, si un código existía y qué premio daba: se podían probar en
     volumen. Dos frenos, como el aviso del banco: veinte consultas cada diez
     minutos por origen y, como el origen se puede repartir, doscientos códigos
     inexistentes por hora en total. El equipo, que los canjea, no tiene tope. */
  if not v_equipo then
    if exists (select 1 from cem_rate_limit where clave = 'premio:fallos' and bloqueado_hasta > now()) then
      raise exception 'Ahora mismo no podemos comprobar códigos. Prueba dentro de un rato.' using errcode = '54000';
    end if;
    if not cem_rate_limit_consumir('premio:ip:' || coalesce(cem_becas_ip(), 'sin-ip'), 20, 600, 1800) then
      raise exception 'Demasiados intentos seguidos. Prueba dentro de un rato.' using errcode = '54000';
    end if;
  end if;
  with buscado as (
    select p.estado, p.caduca_en, c.activa, c.nombre,
           c.premio_tipo, c.premio_valor, c.premio_texto
    from cem_premios p join cem_campanas c on c.id = p.campana_id
    where p.codigo = upper(btrim(coalesce(p_codigo, '')))
  )
  select jsonb_build_object(
    'existe', exists (select 1 from buscado),
    'sirve', exists (select 1 from buscado b
                      where b.estado = 'vigente' and b.activa
                        and (b.caduca_en is null or b.caduca_en > now())),
    'porque', (select case
        when b.estado = 'canjeado' then 'Ese código ya se usó.'
        when b.estado = 'anulado' then 'Ese código fue anulado.'
        when b.caduca_en is not null and b.caduca_en <= now() then 'Ese código ya caducó.'
        when not b.activa then 'Esa promoción ya no está activa.'
        else null end from buscado b),
    'premio_tipo', (select b.premio_tipo from buscado b),
    'premio_valor', (select b.premio_valor from buscado b),
    'premio_texto', (select b.premio_texto from buscado b),
    'campana', (select b.nombre from buscado b))
    || case when exists (select 1 from buscado) then '{}'::jsonb
            else jsonb_build_object('porque', 'Ese código no existe.') end
    into v;
  if not v_equipo and not (v->>'existe')::boolean then
    perform cem_rate_limit_consumir('premio:fallos', 200, 3600, 3600);
  end if;
  return v;
end $$;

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
  /* Cada petición manda un correo a la dirección que se escriba: sin tope, la
     página servía para llenarle el buzón a cualquiera. Diez por hora y por
     origen; a la undécima, media hora de espera. */
  if not cem_is_staff() and not cem_rate_limit_consumir('campana:ip:' || coalesce(cem_becas_ip(), 'sin-ip'), 10, 3600, 1800) then
    raise exception 'Has pedido demasiados códigos seguidos. Prueba dentro de un rato.' using errcode = '54000';
  end if;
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

create or replace function public.cem_formulario_enviar(
  p_codigo text, p_datos jsonb, p_respuestas jsonb default '{}'::jsonb,
  p_origen text default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare
  f        cem_formularios;
  v_campo  text;
  v_cfg    jsonb;
  v_valor  text;
  v_email  text;
  v_tel    text;
  v_nombre text;
  v_apell  text;
  v_lead   uuid;
  v_entra  jsonb := coalesce(p_datos, '{}'::jsonb);
  v_datos  jsonb := '{}'::jsonb;
  v_resp   jsonb := '{}'::jsonb;
  q        record;
  v_ya     boolean;
begin
  /* Un formulario público sin tope es una puerta para llenar de basura la
     lista del equipo. Veinte envíos por hora y por origen. */
  if not cem_rate_limit_consumir('formulario:ip:' || coalesce(cem_becas_ip(), 'sin-ip'), 20, 3600, 1800) then
    raise exception 'Llegaron demasiados envíos seguidos desde aquí. Prueba dentro de un rato.' using errcode = '54000';
  end if;
  select * into f from cem_formularios where codigo = lower(btrim(p_codigo));
  if f.id is null then
    raise exception 'Ese enlace no corresponde a ninguna lista.' using errcode = '42704';
  end if;
  if not f.activo then
    raise exception 'Esta lista ya no está recogiendo inscripciones.' using errcode = '42704';
  end if;
  if f.cierra_en is not null and f.cierra_en <= now() then
    raise exception 'El plazo para apuntarse a esta lista se cerró.' using errcode = '42704';
  end if;

  /* Se recorre lo que el formulario declaró, no lo que vino en la petición.
     Ésa es toda la diferencia: la lista de campos la manda la base. */
  for v_campo, v_cfg in select key, value from jsonb_each(f.campos) loop
    if coalesce((v_cfg->>'activo')::boolean, false) then
      v_valor := nullif(btrim(coalesce(v_entra->>v_campo, '')), '');
      if v_valor is null and coalesce((v_cfg->>'obligatorio')::boolean, false) then
        raise exception 'Falta un dato obligatorio: %.', v_campo;
      end if;
      if v_valor is not null then
        v_datos := v_datos || jsonb_build_object(v_campo, left(v_valor, 500));
      end if;
    end if;
  end loop;

  v_nombre := left(btrim(coalesce(v_datos->>'nombre', '')), 120);
  v_apell  := nullif(left(btrim(coalesce(v_datos->>'apellido', '')), 120), '');
  v_email  := nullif(lower(left(btrim(coalesce(v_datos->>'email', '')), 200)), '');
  v_tel    := nullif(left(btrim(coalesce(v_datos->>'telefono', '')), 40), '');

  if v_email is not null
     and v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$' then
    raise exception 'Ese correo no parece una dirección válida.';
  end if;
  if v_email is null and v_tel is null then
    raise exception 'Hace falta un correo o un teléfono: si no, no hay manera de avisarte.';
  end if;

  /* Las preguntas propias, igual: se recorren las de la base. Una respuesta a
     una pregunta que no es de esta lista no tiene dónde entrar. */
  for q in select * from cem_formulario_preguntas
            where formulario_id = f.id and activa order by orden, created_at loop
    v_valor := nullif(btrim(coalesce(p_respuestas->>(q.id::text), '')), '');
    if v_valor is null and q.obligatoria then
      raise exception 'Falta una respuesta obligatoria: %.', q.etiqueta;
    end if;
    if v_valor is not null then
      v_resp := v_resp || jsonb_build_object(q.id::text,
                  jsonb_build_object('etiqueta', q.etiqueta, 'valor', left(v_valor, 2000)));
    end if;
  end loop;

  if v_email is not null then
    select id into v_lead from cem_leads where lower(btrim(email)) = v_email limit 1;
  else
    select id into v_lead from cem_leads
     where regexp_replace(coalesce(telefono,''), '[^0-9]', '', 'g')
         = regexp_replace(v_tel, '[^0-9]', '', 'g')
       and regexp_replace(v_tel, '[^0-9]', '', 'g') <> '' limit 1;
  end if;

  if v_lead is null then
    insert into cem_leads (nombre, apellido, email, telefono, interes, course_id,
                           origen, como_nos_conocio)
    values (coalesce(nullif(v_nombre, ''), 'Sin nombre'), v_apell, v_email, v_tel,
            f.titulo, f.course_id,
            coalesce(nullif(left(btrim(coalesce(p_origen, '')), 120), ''),
                     'lista:' || f.codigo),
            nullif(btrim(coalesce(v_datos->>'como_nos_conocio', '')), ''))
    returning id into v_lead;
  else
    update cem_leads set
      apellido  = coalesce(apellido, v_apell),
      telefono  = coalesce(telefono, v_tel),
      email     = coalesce(email, v_email),
      course_id = coalesce(course_id, f.course_id),
      interes   = coalesce(interes, f.titulo),
      nombre    = case when coalesce(btrim(nombre), '') = '' then v_nombre else nombre end
     where id = v_lead;
  end if;

  select exists(select 1 from cem_formulario_respuestas
                 where formulario_id = f.id and lead_id = v_lead) into v_ya;

  insert into cem_formulario_respuestas (formulario_id, lead_id, datos, respuestas, origen)
  values (f.id, v_lead, v_datos, v_resp, left(btrim(coalesce(p_origen,'')), 120))
  on conflict (formulario_id, lead_id) where lead_id is not null
  do update set datos = excluded.datos, respuestas = excluded.respuestas,
                created_at = now();

  return jsonb_build_object('ok', true, 'repetido', v_ya,
    'gracias', coalesce(nullif(btrim(coalesce(f.gracias, '')), ''),
      'Listo, quedaste apuntado. Te escribimos en cuanto abra la convocatoria.'),
    'titulo', f.titulo);
end $$;
