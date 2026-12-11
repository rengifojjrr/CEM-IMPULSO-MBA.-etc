-- Seguridad, punto 16 (docs/SEGURIDAD.md): lo que ya avisaba el asesor de Supabase.
--
-- El 11/12/2026 el asesor de seguridad marcaba, de lo de esta aplicación,
-- cinco funciones con el search_path sin fijar («function_search_path_mutable»):
-- las de dar formato a los números, fechas, importes y enlaces del fondo de
-- becas. Sin search_path fijo, una función busca las tablas y funciones que
-- nombra en el esquema que tenga primero quien la llama; si alguien con
-- permiso para crear objetos pusiera ahí una función con el mismo nombre que
-- una de las que éstas usan (upper, to_char…), se ejecutaría la suya. Estas
-- cinco no son security definer y no leen tablas, así que el riesgo era bajo;
-- se fijan igual, que es lo que pide el asesor y lo que tienen todas las demás.
--
-- Lo demás que marca el asesor de lo nuestro es a propósito y está explicado
-- en docs/SEGURIDAD.md (punto 16): tablas con RLS y sin políticas (el patrón
-- de la casa) y funciones security definer que ejecutan anon o authenticated
-- (las públicas a propósito y las que comprueban el rol dentro).

alter function public.cem_becas_numero(text, bigint) set search_path = public;
alter function public.cem_becas_dia_texto(date, text) set search_path = public;
alter function public.cem_becas_enlace(text) set search_path = public;
alter function public.cem_becas_mes_texto(date, text) set search_path = public;
alter function public.cem_becas_usd(numeric, text) set search_path = public;
