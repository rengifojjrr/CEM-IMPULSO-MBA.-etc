// ¿Detecta la revisión una clave secreta escrita en el repositorio?
//   node pruebas/simuladas/secretos.mjs
// Las claves de mentira se arman aquí con trozos, para que este archivo no
// sea él mismo lo que la revisión tiene que encontrar.
import { buscarSecretos } from '../../herramientas/secretos.mjs';

const x = (n) => 'A1b2C3d4E5'.repeat(6).slice(0, n);
const PELIGROSAS = {
  'clave secreta de Stripe (real)': 'sk_' + 'live_' + x(24),
  'clave secreta de Stripe (prueba)': 'sk_' + 'test_' + x(24),
  'clave restringida de Stripe': 'rk_' + 'live_' + x(24),
  'secreto de webhook': 'whsec_' + x(32),
  'clave de Resend': 're_' + x(10) + '_' + x(16),
  'clave de servicio de Supabase': 'sb_' + 'secret_' + x(30),
  'token JWT': 'eyJ' + x(36) + '.' + x(40) + '.' + x(20),
  'clave de Google': 'AIza' + x(35),
  'clave de Anthropic': 'sk-' + 'ant-' + x(40),
  'clave de Groq': 'gsk_' + x(40),
  'token de Meta': 'EAA' + x(50),
  'clave privada': '-----BEGIN ' + 'PRIVATE KEY-----',
  'la contraseña vieja de las pruebas': 'Cem' + 'Demo2026!',
};
const PUBLICAS = {
  'clave publicable de Supabase': 'sb_publishable_' + x(30),
  'clave publicable de Stripe': 'pk_live_' + x(40),
  'secreto de webhook de las pruebas': 'whsec_prueba',
  'id de medición de GA4': 'G-ABCDE12345',
};

let fallos = 0;
const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) fallos++; };
for (const [que, valor] of Object.entries(PELIGROSAS)) {
  const h = buscarSecretos(`const algo = "${valor}";\n`);
  ok(h.length > 0, `detecta ${que}`);
}
for (const [que, valor] of Object.entries(PUBLICAS)) {
  ok(buscarSecretos(`const algo = "${valor}";`).length === 0, `deja pasar ${que}`);
}
const h = buscarSecretos('línea 1\nlínea 2\nclave = "' + 'sk_' + 'live_' + x(24) + '"\n');
ok(h[0]?.linea === 3 && !JSON.stringify(h).includes('sk_live'), 'dice en qué línea, sin enseñar la clave');
console.log(`\n${fallos ? fallos + ' fallo(s)' : 'Todo bien'}`);
process.exitCode = fallos ? 1 : 0;
