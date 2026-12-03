// Lo que comparten las pruebas de navegador simuladas: un servidor de archivos
// con el repositorio tal cual (como GitHub Pages), una sesión falsa y la base
// de Supabase contestada desde aquí. Nada sale a la base de verdad.
const http = require('http');
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..', '..');
const REF = 'vajbsfgojtunamhrzrpf';
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain' };

/* El repositorio servido en un puerto libre, como lo sirve Pages. */
function abrirServidor() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(RAIZ, p);
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('no existe'); return; }
    res.writeHead(200, { 'content-type': TIPOS[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}`, cerrar: () => srv.close() })));
}

/* Una sesión de superadmin que sólo existe en este navegador. */
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const UID = '00000000-0000-4000-8000-000000000001';
const JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', exp: 4102444800, aud: 'authenticated' })}.firma`;
const SESION = { access_token: JWT, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800,
  user: { id: UID, aud: 'authenticated', role: 'authenticated', email: 'prueba@example.com', app_metadata: {}, user_metadata: {} } };
const PERFIL = { cem_my_profile: () => [{ id: UID, rol: 'superadmin', nombre: 'Prueba', apellido: 'Admin', email: 'prueba@example.com', activo: true }],
  cem_debe_cambiar_clave: () => false };

/* Un contexto de navegador con la base simulada: cada RPC se contesta con
   RPC[nombre](argumentos); lo demás de la API, vacío. Sin analítica. */
async function contexto(nav, { RPC = {}, conSesion = false, ...opciones } = {}) {
  const ctx = await nav.newContext({ locale: 'es-ES', ...opciones });
  if (conSesion) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${REF}-auth-token`, JSON.stringify(SESION)]);
  await ctx.route(/googletagmanager|google-analytics|connect\.facebook/, (r) => r.abort());
  await ctx.route(`https://${REF}.supabase.co/**`, async (route) => {
    const u = new URL(route.request().url());
    const m = u.pathname.match(/\/rest\/v1\/rpc\/(\w+)/);
    const todo = { ...(conSesion ? PERFIL : {}), ...RPC };
    let cuerpo = u.pathname.startsWith('/rest/v1/') && !m ? [] : {};
    if (m) cuerpo = todo[m[1]] ? await todo[m[1]](JSON.parse(route.request().postData() || '{}')) : null;
    if (cuerpo && cuerpo.__error) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: cuerpo.__error }) });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cuerpo) });
  });
  return ctx;
}

/* El navegador ya instalado (no hace falta «playwright install»). */
function lanzar() {
  const { chromium } = require('playwright');
  const ruta = '/opt/pw-browsers/chromium';
  return chromium.launch(fs.existsSync(ruta) ? { executablePath: ruta } : {});
}

/* ✓ / ✗ y, al final, el código de salida. */
function marcador() {
  let fallos = 0;
  const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) fallos++; };
  const fin = () => { console.log(`\n${fallos ? fallos + ' fallo(s)' : 'Todo bien'}`); process.exitCode = fallos ? 1 : 0; };
  return { ok, fin };
}

/* Piezas de texto más angostas que su palabra más larga: eso es una celda
   que el teléfono parte letra por letra. Se ejecuta dentro de la página. */
function angostas(selector) {
  const malos = [], lienzo = document.createElement('canvas').getContext('2d');
  const palabra = (txt, el) => { const cs = getComputedStyle(el); lienzo.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return Math.max(0, ...txt.split(/\s+/).filter(Boolean).map((w) => lienzo.measureText(w).width)); };
  document.querySelectorAll(selector).forEach((td) => {
    const caminar = (n) => { for (const h of n.childNodes) {
      if (h.nodeType === 3 && h.textContent.trim().length > 2) {
        const rg = document.createRange(); rg.selectNodeContents(h);
        const w = Math.max(0, ...[...rg.getClientRects()].map((x) => x.width));
        if (w + 2 < palabra(h.textContent.trim(), h.parentElement)) malos.push(`«${h.textContent.trim().slice(0, 20)}» ${Math.round(w)}px`);
      } else if (h.nodeType === 1) {
        const w = h.getBoundingClientRect().width, t = h.textContent.trim();
        if (t.length > 2 && w > 0 && w + 2 < palabra(t, h)) malos.push(`«${t.slice(0, 20)}» ${Math.round(w)}px`);
        caminar(h);
      } } };
    caminar(td);
  });
  return malos;
}

module.exports = { RAIZ, abrirServidor, contexto, lanzar, marcador, angostas };
