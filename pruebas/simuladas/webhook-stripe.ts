// El webhook de Stripe de verdad, con la base y Stripe simulados.
// ═══════════════════════════════════════════════════════════════════════════
// Se le mandan avisos firmados como los de Stripe y se mira qué función de la
// base llama y con qué. No toca la base ni Stripe de verdad.
//
//   deno run --node-modules-dir=none --allow-net --allow-env --allow-read --no-check \
//     pruebas/simuladas/webhook-stripe.ts \
//     file://$PWD/supabase/functions/cem-stripe-webhook/index.ts
const SECRETO = 'whsec_prueba';
const llamadas: { fn: string; args: Record<string, unknown> }[] = [];
const fallanEnLaBase = new Set<string>();
let referenciaYaUsada = false;
const simulada = Deno.serve({ port: 54399, hostname: '127.0.0.1', onListen() {} }, async (req) => {
  const u = new URL(req.url);
  if (u.pathname === '/rest/v1/cem_integraciones') {
    if (u.searchParams.get('select') === 'id') return Response.json([{ id: 'stripe' }]);
    // Según la versión de supabase-js, maybeSingle() pide un objeto o una lista.
    const fila = { datos: { secret_key: 'sk_prueba', webhook_secret: SECRETO } };
    return Response.json(/vnd\.pgrst\.object/.test(req.headers.get('accept') || '') ? fila : [fila]);
  }
  // La sesión de una cuota: «cs_pagada» ya se asentó; las demás no constan.
  if (u.pathname === '/rest/v1/cem_stripe_sesiones') {
    if (req.method !== 'GET') { llamadas.push({ fn: 'cem_stripe_sesiones:' + req.method, args: {} }); return new Response(null, { status: 204 }); }
    const fila = u.searchParams.get('session_id') === 'eq.cs_pagada' ? { estado: 'pagada' } : null;
    return /vnd\.pgrst\.object/.test(req.headers.get('accept') || '') ? (fila ? Response.json(fila) : new Response(null, { status: 406 })) : Response.json(fila ? [fila] : []);
  }
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = u.pathname.slice(13);
    llamadas.push({ fn, args: await req.json() });
    if (fallanEnLaBase.has(fn)) return Response.json({ code: 'PGRST202', message: `Could not find the function public.${fn}` }, { status: 404 });
    // La base rechaza una referencia de pago repetida (es única en el libro).
    if (fn === 'cem_reportar_pago_servidor' && referenciaYaUsada) return Response.json({ code: 'P0001', message: 'Ya hay un pago registrado con esa referencia.' }, { status: 400 });
    return Response.json({ ok: true });
  }
  return Response.json({ error: 'no simulado: ' + u.pathname }, { status: 404 });
});
Deno.env.set('SUPABASE_URL', 'http://127.0.0.1:54399');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'clave-de-servicio-simulada');

// Stripe simulado: «micro» = esperando el depósito de prueba; «camino» = el ACH ya va.
let stripeModo: 'micro' | 'camino' | 'error' | 'lenta' = 'camino';
const pedidasStripe: string[] = [];
const fetchReal = globalThis.fetch;
const fetchSimulado = ((entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entrada instanceof Request ? entrada.url : entrada);
  if (!url.startsWith('https://api.stripe.com/')) return fetchReal(entrada, init);
  pedidasStripe.push(url + ' ' + new Headers(init?.headers).get('authorization'));
  if (stripeModo === 'error') return Promise.resolve(Response.json({ error: { message: 'x' } }, { status: 500 }));
  if (stripeModo === 'lenta') return new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(new DOMException('tarde', 'TimeoutError'))));
  const pago = stripeModo === 'micro'
    ? { id: 'pi_1', status: 'requires_action', next_action: { type: 'verify_with_microdeposits', verify_with_microdeposits: {
        arrival_date: 1763280000, hosted_verification_url: 'https://payments.stripe.com/microdeposit/pacs_1', microdeposit_type: 'descriptor_code' } } }
    : { id: 'pi_1', status: 'processing', next_action: null };
  return Promise.resolve(Response.json(/\/payment_intents\/[^?]+$/.test(url) ? pago : { object: 'list', data: [pago] }));
}) as typeof fetch;
globalThis.fetch = fetchSimulado;

let manejar: (r: Request) => Promise<Response> = async () => new Response('');
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: any) => { manejar = typeof h === 'function' ? h : h.handler; return { finished: Promise.resolve(), shutdown() {} }; };
await import(Deno.args[0]);
/* supabase-js 2.120 envuelve el fetch global al cargarse (su rastreo): se vuelve
   a poner el simulado después, o las consultas a Stripe salen de verdad. */
globalThis.fetch = fetchSimulado;

async function firmar(cuerpo: string, secreto = SECRETO) {
  const t = Math.floor(Date.now() / 1000);
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${t}.${cuerpo}`));
  return `t=${t},v1=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
async function aviso(type: string, object: unknown, secreto?: string) {
  llamadas.length = 0;
  const cuerpo = JSON.stringify({ id: 'evt_x', type, data: { object } });
  const r = await manejar(new Request('https://x/functions/v1/cem-stripe-webhook', {
    method: 'POST', headers: { 'stripe-signature': await firmar(cuerpo, secreto) }, body: cuerpo }));
  return { status: r.status, cuerpo: await r.json(), llamadas: [...llamadas] };
}
let fallos = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { console.log(`${c ? '✓' : '✗'} ${m}${c ? '' : ' ' + JSON.stringify(extra)}`); if (!c) fallos++; };
const SUS = '11111111-2222-4333-8444-000000000001', DON = '11111111-2222-4333-8444-000000000002';

// ── Las donaciones de una vez ──
let r = await aviso('checkout.session.completed', { id: 'cs_3', mode: 'payment', payment_status: 'paid', amount_total: 2500, currency: 'usd', payment_intent: 'pi_3', metadata: { donacion_id: DON } });
ok(r.llamadas[0]?.fn === 'cem_beca_donacion_confirmar_servidor' && !('p_metodo' in r.llamadas[0].args) && r.llamadas[0].args.p_centimos === 2500, 'tarjeta pagada → confirmar, como siempre', r);
stripeModo = 'camino'; pedidasStripe.length = 0;
r = await aviso('checkout.session.completed', { id: 'cs_2', mode: 'payment', payment_status: 'unpaid', payment_intent: 'pi_2', amount_total: 230000, currency: 'usd', metadata: { donacion_id: DON } });
ok(r.llamadas.length === 1 && r.llamadas[0].fn === 'cem_beca_donacion_procesando_servidor', 'ACH ya en camino (eligió su banco) → «en camino»', r);
ok(pedidasStripe[0] === 'https://api.stripe.com/v1/payment_intents/pi_2 Bearer sk_prueba', 'pregunta a Stripe por ESE pago, con la clave de la cuenta', pedidasStripe);
stripeModo = 'micro';
r = await aviso('checkout.session.completed', { id: 'cs_4', mode: 'payment', payment_status: 'unpaid', payment_intent: 'pi_4', customer_details: { email: 'ana@example.com' }, metadata: { donacion_id: DON } });
const dv = r.llamadas[0]?.args || {};
ok(r.status === 200 && r.llamadas.length === 1 && r.llamadas[0].fn === 'cem_beca_donacion_verificando_servidor' && dv.p_id === DON
   && dv.p_url === 'https://payments.stripe.com/microdeposit/pacs_1' && dv.p_llegada === '2025-11-16' && dv.p_tipo === 'descriptor_code' && dv.p_email === 'ana@example.com',
   'ACH escrito a mano → «falta confirmar», con enlace, fecha y tipo', r);
fallanEnLaBase.add('cem_beca_donacion_verificando_servidor');
r = await aviso('checkout.session.completed', { id: 'cs_5', mode: 'payment', payment_status: 'unpaid', payment_intent: 'pi_5', metadata: { donacion_id: DON } });
ok(r.status === 200 && r.llamadas.map((x) => x.fn).join() === 'cem_beca_donacion_verificando_servidor,cem_beca_donacion_procesando_servidor',
   'si la base aún no tiene la función nueva, sigue como hoy: «en camino»', r);
fallanEnLaBase.clear();
stripeModo = 'error';
r = await aviso('checkout.session.completed', { id: 'cs_6', mode: 'payment', payment_status: 'unpaid', payment_intent: 'pi_6', metadata: { donacion_id: DON } });
ok(r.status === 200 && r.llamadas.length === 1 && r.llamadas[0].fn === 'cem_beca_donacion_procesando_servidor', 'si Stripe da error, «en camino» como siempre', r);
stripeModo = 'camino';
r = await aviso('checkout.session.async_payment_succeeded', { id: 'cs_2', mode: 'payment', payment_status: 'paid', amount_total: 230000, currency: 'usd', payment_intent: 'pi_2', metadata: { donacion_id: DON } });
ok(r.llamadas[0]?.fn === 'cem_beca_donacion_confirmar_servidor' && r.llamadas[0].args.p_metodo === 'ach', 'el ACH entra → confirmar con método «ach»', r);
r = await aviso('checkout.session.async_payment_failed', { id: 'cs_2', metadata: { donacion_id: DON } });
ok(r.llamadas[0]?.fn === 'cem_beca_donacion_fallida_servidor', 'el ACH no entra → fallida', r);

// ── La ayuda recurrente ──
stripeModo = 'camino';
r = await aviso('checkout.session.completed', { id: 'cs_1', mode: 'subscription', status: 'complete', payment_status: 'unpaid',
  customer: 'cus_1', subscription: 'sub_1', customer_details: { email: 'Ana@Example.com' }, metadata: { suscripcion_id: SUS } });
ok(r.llamadas.length === 1 && r.llamadas[0].fn === 'cem_beca_recurrente_activar_servidor' && r.llamadas[0].args.p_subscription === 'sub_1', 'alta con el ACH en camino → sólo activar', r);
stripeModo = 'micro'; pedidasStripe.length = 0;
r = await aviso('checkout.session.completed', { id: 'cs_m', mode: 'subscription', payment_status: 'unpaid', customer: 'cus_m', subscription: 'sub_m', metadata: { suscripcion_id: SUS } });
ok(r.llamadas.map((x) => x.fn).join() === 'cem_beca_recurrente_verificando_servidor,cem_beca_recurrente_activar_servidor'
   && pedidasStripe[0] === 'https://api.stripe.com/v1/payment_intents?customer=cus_m&limit=3 Bearer sk_prueba', 'alta con depósito de prueba → «verificando» y DESPUÉS activar', r);
stripeModo = 'lenta';
const t0 = Date.now();
r = await aviso('checkout.session.completed', { id: 'cs_l', mode: 'subscription', payment_status: 'unpaid', customer: 'cus_l', subscription: 'sub_l', metadata: { suscripcion_id: SUS } });
ok(r.status === 200 && r.llamadas.length === 1 && Date.now() - t0 < 6000, `si Stripe tarda, a los 4 s se sigue (${Date.now() - t0} ms)`, r);
stripeModo = 'camino';
const factura = (extra: Record<string, unknown>) => ({ id: 'in_1', number: 'FAC-0001', amount_paid: 399, currency: 'usd', customer_email: 'ana@example.com',
  lines: { data: [{ period: { start: 1763078400, end: 1765670400 } }] }, ...extra });
r = await aviso('invoice.paid', factura({ parent: { subscription_details: { subscription: 'sub_1', metadata: { suscripcion_id: SUS } } } }));
ok(r.llamadas[0]?.fn === 'cem_beca_recurrente_pago_servidor' && r.llamadas[0].args.p_invoice === 'in_1' && r.llamadas[0].args.p_periodo === '2025-11-14', 'cobro mensual → pago', r);
r = await aviso('invoice.paid', factura({ parent: { subscription_details: { subscription: 'sub_x', metadata: {} } } }));
ok(r.status === 200 && r.llamadas.length === 0, 'una factura sin nuestra marca → se ignora', r);
r = await aviso('invoice.payment_failed', factura({ parent: { subscription_details: { subscription: 'sub_1', metadata: { suscripcion_id: SUS } } } }));
ok(r.llamadas[0]?.fn === 'cem_beca_recurrente_fallo_servidor', 'cobro fallido → fallo', r);
r = await aviso('checkout.session.async_payment_failed', { id: 'cs_m', mode: 'subscription', subscription: 'sub_m', metadata: { suscripcion_id: SUS } });
ok(r.llamadas[0]?.fn === 'cem_beca_recurrente_sin_verificar_servidor', 'cuenta sin confirmar en una suscripción → «no llegó a empezar»', r);
r = await aviso('customer.subscription.updated', { id: 'sub_m', status: 'incomplete_expired', metadata: { suscripcion_id: SUS } });
ok(r.llamadas[0]?.fn === 'cem_beca_recurrente_sin_verificar_servidor', 'caducada sin cobrar → «no llegó a empezar»', r);
r = await aviso('customer.subscription.deleted', { id: 'sub_1', status: 'canceled', cancellation_details: { reason: 'cancellation_requested' }, metadata: { suscripcion_id: SUS } });
ok(r.llamadas[0]?.fn === 'cem_beca_recurrente_fin_servidor', 'baja → fin', r);
r = await aviso('invoice.paid', factura({}), 'whsec_falso');
ok(r.status === 401 && r.llamadas.length === 1 && r.llamadas[0].fn === 'cem_seguridad_anotar_servidor'
   && (r.llamadas[0].args as any).p_accion === 'stripe.firma_invalida',
   'firma falsa → 401, sin tocar nada del dinero, y queda anotada para la alerta', r);
fallanEnLaBase.add('cem_seguridad_anotar_servidor');
r = await aviso('invoice.paid', factura({}), 'whsec_falso');
ok(r.status === 401, 'y si anotarla falla, el 401 sale igual', r);
fallanEnLaBase.delete('cem_seguridad_anotar_servidor');

// ── El mismo aviso de una cuota, otra vez (Stripe reintenta durante días) ──
const cuotaPagada = (id: string) => ({ id, mode: 'payment', payment_status: 'paid', amount_total: 10000, currency: 'usd',
  payment_intent: 'pi_' + id, metadata: { installment_id: 'Q1', profile_id: 'P1' } });
r = await aviso('checkout.session.completed', cuotaPagada('cs_pagada'));
ok(r.status === 200 && r.cuerpo.repetido === true && !r.llamadas.some((x) => x.fn === 'cem_reportar_pago_servidor'),
   'aviso repetido de una cuota ya asentada → 200 y no se registra otro pago', r);
referenciaYaUsada = true;
r = await aviso('checkout.session.completed', cuotaPagada('cs_sin_fila'));
ok(r.status === 200 && r.cuerpo.repetido === true && r.llamadas.filter((x) => x.fn === 'cem_reportar_pago_servidor').length === 1,
   'y si la sesión no constaba, la referencia repetida lo para: 200, un solo pago', r);
referenciaYaUsada = false;

await simulada.shutdown();
console.log(`\n${fallos} fallo(s)`);
Deno.exit(fallos ? 1 : 0);
