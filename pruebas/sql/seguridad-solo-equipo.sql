/* Seguridad, punto 3: ninguna operación del equipo responde a quien no es del equipo.
   ==========================================================================
   Se corre en la base LOCAL desechable, nunca en la de verdad:
     herramientas/probar-en-local.sh pruebas/sql/seguridad-solo-equipo.sql

   La lista son las funciones que llaman las pantallas de administración,
   docentes y el generador de certificados y ninguna pantalla de estudiante ni
   pública (sacada con grep de sb.rpc en plataforma/admin, plataforma/docente y
   certificados). Se llama a cada una con todos sus argumentos vacíos, primero
   como estudiante y luego sin sesión. Esconder el botón no protege nada: lo
   que cuenta es que la base diga que no.

   Falla si alguna ESCRIBE en la base para quien no es del equipo (así se
   encontró issue_certificate: cualquier cuenta emitía un diploma que la página
   pública daba por auténtico). Las que contestan sin escribir son las que
   filtran con «where cem_is_staff()» y devuelven vacío; se cuentan, no fallan.
   Las que fallan por otra razón (un argumento vacío que no aceptan) se cuentan
   aparte para mirarlas a mano.

   Y una segunda lista: las funciones de esta app que el navegador PUEDE
   ejecutar pero que ninguna página usa (sacadas el 11/12/2026 de la base,
   restando lo que llaman las páginas). Son las que nadie mira porque no
   aparecen en ninguna pantalla; con más razón, tampoco pueden escribir para
   quien no es del equipo. */
\set QUIET on
\set ON_ERROR_STOP on

insert into auth.users (id, email) values ('a0000000-0000-4000-8000-0000000000e1', 'estudiante@example.com');
insert into cem_profiles (id, nombre, apellido, email, rol, activo)
values ('a0000000-0000-4000-8000-0000000000e1', 'Est', 'Prueba', 'estudiante@example.com', 'estudiante', true)
on conflict (id) do update set rol = 'estudiante', activo = true;

create table pg_temp.resultado (quien text, funcion text, que text, detalle text);

-- Sin contar cem_rate_limit: ahí sólo se apunta el intento, y apuntarlo es el
-- freno contra quien prueba códigos (punto 9), no un dato que cambie.
create function pg_temp.escrituras() returns bigint language sql as $f$
  select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0)::bigint
    from pg_stat_xact_user_tables where schemaname = 'public' and relname <> 'cem_rate_limit';
$f$;

create function pg_temp.llamar_todas(p_quien text, p_funciones text[]) returns void language plpgsql as $f$
declare f record; v_sql text; v_estado text; v_msg text; v_antes bigint;
begin
  for f in
    select p.oid, p.proname, p.pronargs
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = any(p_funciones)
  loop
    v_sql := format('select %I(%s)', f.proname,
                    (select string_agg('null', ',') from generate_series(1, f.pronargs)));
    if f.pronargs = 0 then v_sql := format('select %I()', f.proname); end if;
    v_antes := pg_temp.escrituras();
    begin
      execute v_sql;
      -- Contestó sin error. Si además escribió algo en la base, la dejó hacer
      -- a quien no debía; si no escribió, devolvió lo que filtra su WHERE
      -- (vacío para quien no es del equipo) y se apunta para mirarlo.
      insert into pg_temp.resultado values (p_quien, f.proname,
        case when pg_temp.escrituras() > v_antes then 'ESCRIBE' else 'contesta' end, null);
    exception when insufficient_privilege then
      insert into pg_temp.resultado values (p_quien, f.proname, 'cerrada', null);
    when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_msg = message_text;
      insert into pg_temp.resultado values (p_quien, f.proname,
        case when v_msg ~* '(s[oó]lo|solo|no tienes permiso|no puedes|permiso|equipo|administra|direcci[oó]n|cobranza|entra|sesi[oó]n|personal|autorizad)' then 'cerrada' else 'otro' end,
        v_estado || ' ' || left(v_msg, 90));
    end;
  end loop;
end $f$;
grant all on pg_temp.resultado to authenticated, anon;

-- Como estudiante.
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000000e1', false),
       set_config('request.jwt.claim.role', 'authenticated', false) \g /dev/null
set role authenticated;
select pg_temp.llamar_todas('estudiante', array['cem_a_quien_llamo_hoy','cem_admin_metrics','cem_admin_pedidos_fisicos','cem_alertas_gobierno','cem_anular_certificado','cem_anular_pago','cem_aporte_guardar','cem_aprobar_pago','cem_asignar_cartera_pago','cem_asignar_video','cem_avisar_de_clase','cem_beca_anterior_registrar','cem_beca_donacion_anular','cem_beca_donacion_detalle','cem_beca_donacion_registrar','cem_beca_nuevo_enlace','cem_beca_otorgar','cem_beca_publicacion','cem_beca_regalar','cem_beca_revocar','cem_beca_solicitud_revisar','cem_becas_ajustes_guardar','cem_becas_ajustes_ver','cem_becas_convocatoria_guardar','cem_becas_convocatorias_listar','cem_becas_donaciones_listar','cem_becas_listar','cem_becas_mes','cem_becas_movimientos','cem_becas_paquete_guardar','cem_becas_recurrente_guardar','cem_becas_recurrentes_listar','cem_becas_resumen','cem_becas_solicitudes_listar','cem_borrar_datos_de_prueba','cem_bot_borrador_confirmar','cem_bot_borrador_descartar','cem_bot_borradores_listar','cem_bot_conversacion_ver','cem_bot_conversaciones_de','cem_bot_conversaciones_listar','cem_bot_deshacer','cem_bot_escuchado_listar','cem_bot_escuchado_resolver','cem_bot_ficha_apagar','cem_bot_ficha_guardar','cem_bot_fichas','cem_bot_guion_borrar','cem_bot_guion_guardar','cem_bot_guiones_listar','cem_bot_guiones_probar','cem_bot_lo_que_hizo','cem_bot_olvidar_numero','cem_bot_panel','cem_bot_quien_habla','cem_bot_registrar_numero','cem_campana_borrar','cem_campana_encender','cem_campana_guardar','cem_campanas_listar','cem_cartera_historial','cem_cartera_por_cobrar','cem_carteras_saldos','cem_cierre_de_mes','cem_cola_de_correccion','cem_comentario_usar','cem_compra_invitado_rechazar','cem_compras_invitado_pendientes','cem_conciliar','cem_conciliar_sugerencias','cem_confirmar_llegada','cem_correo_descartar','cem_correo_estado','cem_correo_html','cem_correo_proveedor_guardar','cem_correo_proveedor_quitar','cem_correo_prueba','cem_correo_reintentar','cem_correo_tirar_los_de_mentira','cem_correo_vaciar_ahora','cem_cuentas_sin_ficha','cem_curso_lecciones_de_video','cem_de_donde_vienen','cem_desconciliar','cem_diplomas_de','cem_docente_quien_se_esta_yendo','cem_dudas_pendientes','cem_eliminar_conversion','cem_embudo','cem_emitir_certificado_modulo','cem_evaluar_insignias_todos','cem_expediente','cem_extracto_cargar','cem_formulario_borrar','cem_formulario_guardar','cem_formulario_preguntas_guardar','cem_formulario_respuestas_listar','cem_formularios_listar','cem_gasto_clasificar','cem_grade_submission','cem_guardar_conversion','cem_guardar_evaluacion','cem_guardar_playlist','cem_guardar_tasa_manual','cem_hay_datos_de_prueba','cem_identidad_para_revisar','cem_identidad_resolver','cem_insignia_alcance','cem_invitacion_anular','cem_invitaciones_equipo_listar','cem_invitaciones_listar','cem_invitar','cem_invitar_a_curso','cem_issue_certificate','cem_lead_atender','cem_lead_enviar_plantilla','cem_lead_envios_listar','cem_lead_materiales_listar','cem_lead_responder','cem_leads_enviar_masivo','cem_leads_listar','cem_liquidacion_eliminar','cem_liquidacion_guardar','cem_liquidaciones_listar','cem_metodo_pago_guardar','cem_metricas_estudiantes','cem_metricas_evaluacion','cem_modulos_de_la_inscripcion','cem_pedido_fisico_estado','cem_pedidos_fisicos_estado_lote','cem_pendientes_de_hoy','cem_plantilla_mensaje_borrar','cem_plantilla_mensaje_guardar','cem_plantilla_usada','cem_plantillas_mensaje_listar','cem_por_canal','cem_premio_canjear','cem_premio_comprobar','cem_premios_listar','cem_puente_modo_poner','cem_puente_ver','cem_puntaje_evaluacion','cem_puntajes_cohorte','cem_reabrir_entrega','cem_rechazar_pago','cem_recurso_borrar','cem_recurso_guardar','cem_recurso_quienes','cem_recursos_listar','cem_register_payment','cem_reparto','cem_reparto_sin_clasificar','cem_resolver_solicitud_inscripcion','cem_resumen_grupo','cem_retirar_invitacion','cem_revisar_funciones','cem_revisar_politicas','cem_ronda_guardar','cem_rotar_clave_webhook','cem_sembrar_datos_de_prueba','cem_series_carteras','cem_series_cobranza','cem_series_gobierno','cem_series_grupo','cem_series_tablero','cem_short_borrar','cem_short_guardar','cem_short_publicar','cem_shorts_ordenar','cem_stripe_config_estado','cem_stripe_cuenta_guardar','cem_stripe_cuenta_quitar','cem_stripe_cuentas','cem_stripe_cuentas_nombres','cem_stripe_guardar','cem_stripe_quitar','cem_tasa_bcv_pedir','cem_tasa_bcv_recoger','cem_tasa_estado','cem_tasa_soltar_manual','cem_update_certificate','cem_ver_como','cem_youtube_app_estado','cem_youtube_app_guardar','cem_youtube_app_quitar','cem_youtube_desconectar','cert_lote_agregar_persona','cert_lote_completar_modulo','cert_lote_editar_modulo','cert_lote_guardar','cert_persona_editar','delete_all_cert_certificates','delete_cert_template','get_cert_template','issue_certificate','list_cert_carpetas','list_cert_certificates','list_cert_certificates_de_lote','list_cert_lotes','list_cert_templates_light','replace_cert_certificate','restore_certificate','revoke_certificate','save_cert_carpetas','save_cert_template']) \g /dev/null
select pg_temp.llamar_todas('estudiante (ninguna página la usa)', array['cem_acceso_abierto','cem_aporte_eliminar','cem_aprobar_pago_multi','cem_banco_preguntas','cem_becas_puede_ver','cem_bot_apuntarme','cem_bot_contexto_publico','cem_bot_dejar_contacto','cem_bot_escalar','cem_bot_guardar','cem_bot_historial','cem_bot_mis_numeros','cem_bot_olvidar_mi_numero','cem_bot_registrar_mi_numero','cem_can_read_all','cem_convocatoria_de','cem_convocatoria_publica','cem_dicta_cohorte','cem_docente_de_cohorte','cem_docente_de_curso','cem_donde_pagar_publico','cem_es_admin','cem_es_auditor','cem_esta_en_cohorte','cem_extracto_quitar','cem_iniciar_intento','cem_is_staff','cem_is_teacher','cem_manifiesto_de_respaldo','cem_msg_puedo_escribir','cem_owns_enrollment','cem_puede_cobranza','cem_puede_invitar_a','cem_puede_ver_leccion','cem_replanificar_cuotas','cem_reportar_pago_servidor','cem_reproducciones_sospechosas','cem_resolver_solicitud_perfil','cem_revisar_cuotas','cem_role','cem_slug_de_certificado','cem_temario_publico','cem_verify_certificate','cert_exigir_gestor','cert_lote_personas','cert_puede_gestionar','get_cert_settings','is_cert_admin','save_cert_settings']) \g /dev/null
reset role;

-- Sin sesión.
select set_config('request.jwt.claim.sub', '', false),
       set_config('request.jwt.claim.role', 'anon', false) \g /dev/null
set role anon;
select pg_temp.llamar_todas('anon', array['cem_a_quien_llamo_hoy','cem_admin_metrics','cem_admin_pedidos_fisicos','cem_alertas_gobierno','cem_anular_certificado','cem_anular_pago','cem_aporte_guardar','cem_aprobar_pago','cem_asignar_cartera_pago','cem_asignar_video','cem_avisar_de_clase','cem_beca_anterior_registrar','cem_beca_donacion_anular','cem_beca_donacion_detalle','cem_beca_donacion_registrar','cem_beca_nuevo_enlace','cem_beca_otorgar','cem_beca_publicacion','cem_beca_regalar','cem_beca_revocar','cem_beca_solicitud_revisar','cem_becas_ajustes_guardar','cem_becas_ajustes_ver','cem_becas_convocatoria_guardar','cem_becas_convocatorias_listar','cem_becas_donaciones_listar','cem_becas_listar','cem_becas_mes','cem_becas_movimientos','cem_becas_paquete_guardar','cem_becas_recurrente_guardar','cem_becas_recurrentes_listar','cem_becas_resumen','cem_becas_solicitudes_listar','cem_borrar_datos_de_prueba','cem_bot_borrador_confirmar','cem_bot_borrador_descartar','cem_bot_borradores_listar','cem_bot_conversacion_ver','cem_bot_conversaciones_de','cem_bot_conversaciones_listar','cem_bot_deshacer','cem_bot_escuchado_listar','cem_bot_escuchado_resolver','cem_bot_ficha_apagar','cem_bot_ficha_guardar','cem_bot_fichas','cem_bot_guion_borrar','cem_bot_guion_guardar','cem_bot_guiones_listar','cem_bot_guiones_probar','cem_bot_lo_que_hizo','cem_bot_olvidar_numero','cem_bot_panel','cem_bot_quien_habla','cem_bot_registrar_numero','cem_campana_borrar','cem_campana_encender','cem_campana_guardar','cem_campanas_listar','cem_cartera_historial','cem_cartera_por_cobrar','cem_carteras_saldos','cem_cierre_de_mes','cem_cola_de_correccion','cem_comentario_usar','cem_compra_invitado_rechazar','cem_compras_invitado_pendientes','cem_conciliar','cem_conciliar_sugerencias','cem_confirmar_llegada','cem_correo_descartar','cem_correo_estado','cem_correo_html','cem_correo_proveedor_guardar','cem_correo_proveedor_quitar','cem_correo_prueba','cem_correo_reintentar','cem_correo_tirar_los_de_mentira','cem_correo_vaciar_ahora','cem_cuentas_sin_ficha','cem_curso_lecciones_de_video','cem_de_donde_vienen','cem_desconciliar','cem_diplomas_de','cem_docente_quien_se_esta_yendo','cem_dudas_pendientes','cem_eliminar_conversion','cem_embudo','cem_emitir_certificado_modulo','cem_evaluar_insignias_todos','cem_expediente','cem_extracto_cargar','cem_formulario_borrar','cem_formulario_guardar','cem_formulario_preguntas_guardar','cem_formulario_respuestas_listar','cem_formularios_listar','cem_gasto_clasificar','cem_grade_submission','cem_guardar_conversion','cem_guardar_evaluacion','cem_guardar_playlist','cem_guardar_tasa_manual','cem_hay_datos_de_prueba','cem_identidad_para_revisar','cem_identidad_resolver','cem_insignia_alcance','cem_invitacion_anular','cem_invitaciones_equipo_listar','cem_invitaciones_listar','cem_invitar','cem_invitar_a_curso','cem_issue_certificate','cem_lead_atender','cem_lead_enviar_plantilla','cem_lead_envios_listar','cem_lead_materiales_listar','cem_lead_responder','cem_leads_enviar_masivo','cem_leads_listar','cem_liquidacion_eliminar','cem_liquidacion_guardar','cem_liquidaciones_listar','cem_metodo_pago_guardar','cem_metricas_estudiantes','cem_metricas_evaluacion','cem_modulos_de_la_inscripcion','cem_pedido_fisico_estado','cem_pedidos_fisicos_estado_lote','cem_pendientes_de_hoy','cem_plantilla_mensaje_borrar','cem_plantilla_mensaje_guardar','cem_plantilla_usada','cem_plantillas_mensaje_listar','cem_por_canal','cem_premio_canjear','cem_premio_comprobar','cem_premios_listar','cem_puente_modo_poner','cem_puente_ver','cem_puntaje_evaluacion','cem_puntajes_cohorte','cem_reabrir_entrega','cem_rechazar_pago','cem_recurso_borrar','cem_recurso_guardar','cem_recurso_quienes','cem_recursos_listar','cem_register_payment','cem_reparto','cem_reparto_sin_clasificar','cem_resolver_solicitud_inscripcion','cem_resumen_grupo','cem_retirar_invitacion','cem_revisar_funciones','cem_revisar_politicas','cem_ronda_guardar','cem_rotar_clave_webhook','cem_sembrar_datos_de_prueba','cem_series_carteras','cem_series_cobranza','cem_series_gobierno','cem_series_grupo','cem_series_tablero','cem_short_borrar','cem_short_guardar','cem_short_publicar','cem_shorts_ordenar','cem_stripe_config_estado','cem_stripe_cuenta_guardar','cem_stripe_cuenta_quitar','cem_stripe_cuentas','cem_stripe_cuentas_nombres','cem_stripe_guardar','cem_stripe_quitar','cem_tasa_bcv_pedir','cem_tasa_bcv_recoger','cem_tasa_estado','cem_tasa_soltar_manual','cem_update_certificate','cem_ver_como','cem_youtube_app_estado','cem_youtube_app_guardar','cem_youtube_app_quitar','cem_youtube_desconectar','cert_lote_agregar_persona','cert_lote_completar_modulo','cert_lote_editar_modulo','cert_lote_guardar','cert_persona_editar','delete_all_cert_certificates','delete_cert_template','get_cert_template','issue_certificate','list_cert_carpetas','list_cert_certificates','list_cert_certificates_de_lote','list_cert_lotes','list_cert_templates_light','replace_cert_certificate','restore_certificate','revoke_certificate','save_cert_carpetas','save_cert_template']) \g /dev/null
select pg_temp.llamar_todas('anon (ninguna página la usa)', array['cem_acceso_abierto','cem_aporte_eliminar','cem_aprobar_pago_multi','cem_banco_preguntas','cem_becas_puede_ver','cem_bot_apuntarme','cem_bot_contexto_publico','cem_bot_dejar_contacto','cem_bot_escalar','cem_bot_guardar','cem_bot_historial','cem_bot_mis_numeros','cem_bot_olvidar_mi_numero','cem_bot_registrar_mi_numero','cem_can_read_all','cem_convocatoria_de','cem_convocatoria_publica','cem_dicta_cohorte','cem_docente_de_cohorte','cem_docente_de_curso','cem_donde_pagar_publico','cem_es_admin','cem_es_auditor','cem_esta_en_cohorte','cem_extracto_quitar','cem_iniciar_intento','cem_is_staff','cem_is_teacher','cem_manifiesto_de_respaldo','cem_msg_puedo_escribir','cem_owns_enrollment','cem_puede_cobranza','cem_puede_invitar_a','cem_puede_ver_leccion','cem_replanificar_cuotas','cem_reportar_pago_servidor','cem_reproducciones_sospechosas','cem_resolver_solicitud_perfil','cem_revisar_cuotas','cem_role','cem_slug_de_certificado','cem_temario_publico','cem_verify_certificate','cert_exigir_gestor','cert_lote_personas','cert_puede_gestionar','get_cert_settings','is_cert_admin','save_cert_settings']) \g /dev/null
reset role;

\pset format unaligned
\pset tuples_only on
select format('%s: %s cerradas, %s contestan sin escribir nada, %s por revisar a mano, %s ESCRIBEN', quien,
              count(*) filter (where que = 'cerrada'), count(*) filter (where que = 'contesta'),
              count(*) filter (where que = 'otro'), count(*) filter (where que = 'ESCRIBE'))
  from pg_temp.resultado group by quien order by quien;
select format('FALLA: %s llama a %s y la base le deja escribir', quien, funcion)
  from pg_temp.resultado where que = 'ESCRIBE' order by quien, funcion;
