// La puerta de Meta del webhook de WhatsApp: sólo pasa lo que firma Meta.
// ═══════════════════════════════════════════════════════════════════════════
//   deno run --node-modules-dir=none --allow-net --allow-env --allow-read --no-check \
//     pruebas/simuladas/webhook-whatsapp.ts \
//     file://$PWD/supabase/functions/cem-whatsapp/index.ts
//
// No toca la base ni Meta: los avisos que se mandan no traen mensajes de texto
// (sólo un acuse), así que si la firma vale la función contesta «ok» sin
// llegar a la asistente. Lo que se prueba es la puerta.
const SECRETO = 'app_secret_de_prueba';
Deno.env.set('WHATSAPP_APP_SECRET', SECRETO);
Deno.env.set('SUPABASE_URL', 'http://127.0.0.1:54398');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'clave-de-servicio-simulada');

let manejar: (r: Request) => Promise<Response> = async () => new Response('');
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: any) => { manejar = typeof h === 'function' ? h : h.handler; return { finished: Promise.resolve(), shutdown() {} }; };
await import(Deno.args[0]);

async function firma(cuerpo: string, secreto = SECRETO) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(cuerpo));
  return 'sha256=' + [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Un acuse de lectura de Meta: llega por la misma puerta, pero no es una pregunta.
const cuerpo = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.x', status: 'read' }] } }] }] });
const enviar = (cabeceras: Record<string, string>, b = cuerpo) =>
  manejar(new Request('https://x/functions/v1/cem-whatsapp', { method: 'POST', headers: cabeceras, body: b }));

let fallos = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) fallos++; };

ok((await enviar({})).status === 403, 'sin firma → 403');
ok((await enviar({ 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) })).status === 403, 'firma inventada → 403');
ok((await enviar({ 'x-hub-signature-256': await firma(cuerpo, 'otro-secreto') })).status === 403, 'firmado con otro secreto → 403');
ok((await enviar({ 'x-hub-signature-256': await firma(cuerpo) }, cuerpo.replace('read', 'sent'))).status === 403,
  'cuerpo cambiado después de firmar → 403');
const bueno = await enviar({ 'x-hub-signature-256': await firma(cuerpo) });
ok(bueno.status === 200 && (await bueno.text()) === 'ok', 'firmado por Meta → 200');
ok((await manejar(new Request('https://x/functions/v1/cem-whatsapp', { method: 'POST', headers: { 'x-cem-puente': 'adivina' }, body: '{}' }))).status === 403,
  'el puente con un secreto equivocado sigue cerrado');

console.log(`\n${fallos ? fallos + ' fallo(s)' : 'Todo bien'}`);
Deno.exit(fallos ? 1 : 0);
