// Todas las pruebas simuladas, una tras otra:
//   node pruebas/simuladas/correr.mjs [carpeta-para-capturas]
// La del webhook necesita Deno; si no está, se salta y se dice.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const capturas = process.argv[2] ? [path.resolve(process.argv[2])] : [];
const pruebas = [
  ['secretos', 'node', [path.join(aqui, 'secretos.mjs')]],
  ['recibo-verificar', 'node', [path.join(aqui, 'recibo-verificar.cjs'), ...capturas]],
  ['certificados-telefono', 'node', [path.join(aqui, 'certificados-telefono.cjs'), ...capturas]],
  ['certificados-funciones', 'node', [path.join(aqui, 'certificados-funciones.cjs')]],
  ['xss', 'node', [path.join(aqui, 'xss.cjs')]],
  ['tarjetas-telefono', 'node', [path.join(aqui, 'tarjetas-telefono.cjs'), ...capturas]],
  ['webhook-stripe', process.env.DENO || 'deno', ['run', '--node-modules-dir=none', '--allow-net', '--allow-env', '--allow-read', '--no-check', '--no-lock',
    path.join(aqui, 'webhook-stripe.ts'), 'file://' + path.join(raiz, 'supabase/functions/cem-stripe-webhook/index.ts')]],
  ['asistente-herramientas', process.env.DENO || 'deno', ['run', '--node-modules-dir=none', '--allow-net', '--allow-env', '--allow-read', '--no-check', '--no-lock',
    path.join(aqui, 'asistente-herramientas.ts')]],
  ['webhook-whatsapp', process.env.DENO || 'deno', ['run', '--node-modules-dir=none', '--allow-net', '--allow-env', '--allow-read', '--no-check', '--no-lock',
    path.join(aqui, 'webhook-whatsapp.ts'), 'file://' + path.join(raiz, 'supabase/functions/cem-whatsapp/index.ts')]],
  ['precio-del-servidor', process.env.DENO || 'deno', ['run', '--node-modules-dir=none', '--allow-net', '--allow-env', '--allow-read', '--no-check', '--no-lock',
    path.join(aqui, 'precio-del-servidor.ts'), raiz]],
];
const resultado = [];
for (const [nombre, cmd, args] of pruebas) {
  console.log(`\n══ ${nombre} ══`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: raiz });
  resultado.push([nombre, r.error?.code === 'ENOENT' ? 'saltada (no está ' + cmd + ')' : r.status === 0 ? 'bien' : 'FALLÓ']);
}
console.log('\n' + resultado.map(([n, r]) => `${r === 'bien' ? '✓' : r === 'FALLÓ' ? '✗' : '·'} ${n}: ${r}`).join('\n'));
process.exitCode = resultado.some(([, r]) => r === 'FALLÓ') ? 1 : 0;
