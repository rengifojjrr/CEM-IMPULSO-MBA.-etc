// Seguridad, punto 6: quien edita la petición no elige cuánto paga.
// ═══════════════════════════════════════════════════════════════════════════
// Las tres puertas que abren un cobro en Stripe —pagar una cuota, comprar sin
// cuenta y donar— se cargan de verdad, con la base y Stripe simulados. A cada
// una se le manda la petición «editada» que mandaría alguien con las
// herramientas del navegador abiertas (monto 0,01, unit_amount 1, precio 0,01…)
// y se mira qué importe le llega a Stripe: tiene que ser el de la base.
//
//   deno run --node-modules-dir=none --allow-net --allow-env --allow-read --no-check \
//     pruebas/simuladas/precio-del-servidor.ts <raíz del repositorio>
//
// Se comprobó al escribirla: con una cuota que se cobrara por `cuerpo.monto`,
// la primera comprobación falla («Stripe recibió 1 céntimo»).
const raiz = Deno.args[0] || Deno.cwd();
const modulo = (n: string) => `file://${raiz}/supabase/functions/${n}/index.ts`;

// ── La base simulada ──────────────────────────────────────────────────────
// Lo que la base dice que vale cada cosa. Nada de esto sale de la petición.
const CUOTA = { id: 'Q1', monto: 1000, saldo: 1000, moneda: 'USD', estado: 'pendiente', numero: 2,
  cem_enrollments: { profile_id: 'P-A', cem_courses: { nombre: 'MBA', stripe_cuenta: null, stripe_product_id: null } } };
const CUOTA_AJENA = { ...CUOTA, id: 'Q2', cem_enrollments: { ...CUOTA.cem_enrollments, profile_id: 'P-B' } };
const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
const uno = (req: Request, fila: unknown) =>
  Response.json(/vnd\.pgrst\.object/.test(req.headers.get('accept') || '') ? fila : (fila ? [fila] : []));

Deno.serve({ port: 54398, hostname: '127.0.0.1', onListen() {} }, async (req) => {
  const u = new URL(req.url);
  const p = u.pathname;
  if (p.startsWith('/rest/v1/rpc/')) {
    const fn = p.slice(13);
    const args = await req.json().catch(() => ({}));
    rpcs.push({ fn, args });
    if (fn === 'cem_my_profile') {
      const quien = req.headers.get('authorization');
      return Response.json(quien === 'Bearer sesion-de-a' ? [{ id: 'P-A', email: 'a@pruebas.local' }] : []);
    }
    if (fn === 'cem_compra_invitado_abrir') {
      return Response.json({ compra_id: 'C1', curso: 'MBA', a_cobrar_ahora: 350, moneda: 'USD', cuotas: 1, email: 'a@pruebas.local' });
    }
    if (fn === 'cem_beca_donacion_abrir') {
      // Con paquete, el importe es el del paquete; sin él, el que pidió la
      // persona dentro de los límites que la base comprueba.
      const monto = args.p_paquete_id ? 250 : Number(args.p_monto);
      return Response.json({ donacion_id: 'D1', monto, paquete: args.p_paquete_id ? 'Una matrícula' : null, stripe_cuenta: null });
    }
    return Response.json(null);
  }
  if (req.method !== 'GET') return new Response(null, { status: 204 });
  if (p === '/rest/v1/cem_integraciones') return uno(req, { datos: { secret_key: 'sk_prueba' } });
  if (p === '/rest/v1/cem_courses') return uno(req, { stripe_cuenta: null, stripe_product_id: null });
  if (p === '/rest/v1/cem_becas_ajustes') return uno(req, { ach_activo: false });
  if (p === '/rest/v1/cem_installments') {
    const id = u.searchParams.get('id');
    return uno(req, id === 'eq.Q1' ? CUOTA : id === 'eq.Q2' ? CUOTA_AJENA : null);
  }
  return Response.json({ error: 'no simulado: ' + p }, { status: 404 });
});
Deno.env.set('SUPABASE_URL', 'http://127.0.0.1:54398');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'clave-de-servicio-simulada');
Deno.env.set('SUPABASE_ANON_KEY', 'clave-publica-simulada');

// ── Stripe simulado: se queda con lo que le pidieron ──────────────────────
const aStripe: URLSearchParams[] = [];
const fetchReal = globalThis.fetch;
const fetchSimulado = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entrada instanceof Request ? entrada.url : entrada);
  if (!url.startsWith('https://api.stripe.com/')) return fetchReal(entrada, init);
  aStripe.push(new URLSearchParams(String(init?.body ?? '')));
  return Response.json({ id: 'cs_prueba', url: 'https://checkout.stripe.com/c/pay/cs_prueba' });
}) as typeof fetch;
globalThis.fetch = fetchSimulado;

// Cada función se carga de verdad; Deno.serve se intercepta para quedarse
// con su manejador en vez de abrir un puerto.
type Manejador = (r: Request) => Promise<Response>;
const manejadores: Record<string, Manejador> = {};
let ultimo: Manejador | null = null;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: any) => { ultimo = typeof h === 'function' ? h : h.handler; return { finished: Promise.resolve(), shutdown() {} }; };
for (const n of ['cem-stripe-checkout', 'cem-comprar', 'cem-donar']) {
  ultimo = null;
  await import(modulo(n));
  if (!ultimo) throw new Error(`${n} no registró su manejador`);
  manejadores[n] = ultimo;
}
// supabase-js envuelve el fetch global al cargarse: se vuelve a poner el simulado.
globalThis.fetch = fetchSimulado;

async function pedir(n: string, cuerpo: unknown, sesion?: string) {
  aStripe.length = 0; rpcs.length = 0;
  const r = await manejadores[n](new Request(`https://x/functions/v1/${n}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://escuelacem.com',
      ...(sesion ? { authorization: `Bearer ${sesion}` } : {}) },
    body: JSON.stringify(cuerpo),
  }));
  return { status: r.status, cuerpo: await r.json().catch(() => ({})), stripe: [...aStripe], rpcs: [...rpcs] };
}
const importe = (s?: URLSearchParams) => s?.get('line_items[0][price_data][unit_amount]');
let fallos = 0;
const ok = (c: boolean, m: string, extra?: unknown) => {
  console.log(`${c ? '✓' : '✗'} ${m}${c ? '' : ' ' + JSON.stringify(extra)}`);
  if (!c) fallos++;
};
const EDITADO = { monto: 0.01, saldo: 0.01, unit_amount: 1, amount: 1, precio: 0.01, total: 0.01, a_cobrar_ahora: 0.01, moneda: 'jpy' };

// ── Una cuota ──
let r = await pedir('cem-stripe-checkout', { installment_id: 'Q1', ...EDITADO }, 'sesion-de-a');
ok(r.status === 200 && importe(r.stripe[0]) === '100000',
  'cuota: la petición dice 0,01 y Stripe recibe lo que debe la cuota (100000 céntimos)',
  { status: r.status, importe: importe(r.stripe[0]), cuerpo: r.cuerpo });
ok(r.stripe[0]?.get('line_items[0][price_data][currency]') === 'usd', 'cuota: y en la moneda de la cuota, no en la que manda el navegador', r.stripe[0]?.get('line_items[0][price_data][currency]'));
r = await pedir('cem-stripe-checkout', { installment_id: 'Q2' }, 'sesion-de-a');
ok(r.status === 403 && r.stripe.length === 0, 'cuota de otra persona → 403, y a Stripe no se le pide nada', r);
r = await pedir('cem-stripe-checkout', { installment_id: 'Q1' });
ok(r.status === 401 && r.stripe.length === 0, 'sin sesión → 401, y a Stripe no se le pide nada', r);

// ── Comprar sin cuenta ──
r = await pedir('cem-comprar', { curso_id: 'K1', nombre: 'Ana Prueba', email: 'a@pruebas.local', cuotas: 1, ...EDITADO });
const abrir = r.rpcs.find((x) => x.fn === 'cem_compra_invitado_abrir');
ok(!!abrir && !Object.keys(abrir.args).some((k) => /monto|precio|importe|total|amount|cobrar/i.test(k)),
  'compra: a la base no le llega ningún importe del navegador (sólo programa, persona, plan)', abrir?.args);
ok(r.status === 200 && importe(r.stripe[0]) === '35000', 'compra: Stripe recibe el precio que puso la base (35000 céntimos)', { status: r.status, importe: importe(r.stripe[0]), cuerpo: r.cuerpo });

// ── Donar con un paquete ──
r = await pedir('cem-donar', { paquete_id: 'PAQ-1', ...EDITADO });
const don = r.rpcs.find((x) => x.fn === 'cem_beca_donacion_abrir');
ok(don?.args.p_monto === null, 'donación con paquete: el importe del navegador ni se le pasa a la base', don?.args);
ok(r.status === 200 && importe(r.stripe[0]) === '25000', 'donación con paquete: Stripe recibe el precio del paquete (25000 céntimos)', { status: r.status, importe: importe(r.stripe[0]), cuerpo: r.cuerpo });
// «Otro monto» es la persona eligiendo cuánto dona, a propósito: lo que la
// protege son los límites de cem_beca_donacion_abrir (su prueba es SQL).
r = await pedir('cem-donar', { monto: 40 });
ok(r.status === 200 && importe(r.stripe[0]) === '4000', 'donación libre: Stripe recibe el importe que devolvió la base, no otro', { status: r.status, importe: importe(r.stripe[0]) });

console.log(`${fallos} fallo(s)`);
Deno.exit(fallos ? 1 : 0);
