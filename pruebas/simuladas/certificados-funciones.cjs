// Lo que hace la pantalla de certificados, con la base simulada:
//   node pruebas/simuladas/certificados-funciones.cjs
// · buscar varias cédulas (o nombres) de una vez;
// · el botón «⬇ PDF» de cada certificado;
// · «Descargar PDF» en la página pública de verificación.
// Los PDF se comprueban con pdfinfo (poppler-utils) si está instalado.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { abrirServidor, contexto, lanzar, marcador } = require('./comun.cjs');

const TODOS = [['c1', 'Erika Prueba', '11.111.111'], ['c2', 'Vilmary Prueba', '22.222.222'], ['c3', 'Yeimar Prueba', '33.333.333'], ['c4', 'Alejandra Prueba', '44.444.444']]
  .map(([id, n, c], i) => ({ id, estado: 'vigente', plantilla_nombre: 'Diploma de prueba', created_at: `2026-08-2${i}T14:30:00Z`, reemplaza_a: null, datos: { Nombre: n, cedula: c, Fecha: 'Agosto de 2026' } }));
const busquedas = [];
const RPC = {
  list_cert_templates_light: () => [{ id: 't1', nombre: 'Diploma de prueba' }],
  get_cert_template: () => [{ id: 't1', nombre: 'Diploma de prueba', config: {} }],
  list_cert_carpetas: () => [], list_cert_lotes: () => [],
  list_cert_certificates: (a) => {
    busquedas.push(a.p_busca);
    const q = a.p_busca; if (!q) return TODOS;
    const d = q.replace(/\D/g, '');
    return TODOS.filter((c) => JSON.stringify(c.datos).toLowerCase().includes(q.toLowerCase()) || (d && c.datos.cedula.replace(/\D/g, '').includes(d)));
  },
};
// Un fondo blanco de un píxel, estirado al tamaño de la plantilla.
const FONDO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
const PUBLICO = { estado: 'vigente', entidad_emisora: 'CEM International', titulo: 'Diploma de prueba', emitido_en: '2026-08-20T14:30:00Z',
  datos: { Nombre: 'Erika Prueba', cedula: '11.111.111', Fecha: 'Agosto de 2026' } };
const RPC_PUBLICO = {
  get_certificado_publico: () => [PUBLICO],
  cert_publico_para_dibujar: () => [{ ...PUBLICO, config: { background: FONDO, bgWidth: 1200, bgHeight: 1697, fields: [] } }],
};
const pdfinfo = (f) => { try { return execFileSync('pdfinfo', [f]).toString(); } catch { return null; } };
const { ok, fin } = marcador();

(async () => {
  const srv = await abrirServidor();
  const nav = await lanzar();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cem-cert-'));
  const errores = [];

  // ── El generador del equipo.
  const ctx = await contexto(nav, { viewport: { width: 390, height: 844 }, conSesion: true, RPC, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errores.push(`generador: ${e}`));
  await p.goto(`${srv.url}/plataforma/admin/certificados-plantillas.html`, { waitUntil: 'networkidle' });
  await p.waitForSelector('#listaEmitidosWrap table', { timeout: 30000 });
  const filas = () => p.locator('#listaEmitidosWrap tr[id^="emitido-"]').count();
  const esperarFilas = (n) => p.waitForFunction((n) => document.querySelectorAll('#listaEmitidosWrap tr[id^="emitido-"]').length === n, n, { timeout: 8000 }).catch(() => {});

  busquedas.length = 0;
  await p.fill('#buscarEmitidos', '22.222.222 33333333 99999999');
  await esperarFilas(2);
  const datos = await p.$$eval('#listaEmitidosWrap tr[id^="emitido-"] td.datos', (t) => t.map((x) => x.innerText));
  ok(datos.length === 2 && datos.some((x) => /Vilmary/.test(x)) && datos.some((x) => /Yeimar/.test(x)), `tres cédulas separadas por espacios → las dos que existen (${datos.length})`);
  ok(JSON.stringify([...busquedas].sort()) === JSON.stringify(['22.222.222', '33333333', '99999999']), `una búsqueda por cédula ${JSON.stringify(busquedas)}`);
  ok(/Sin certificados para: 99999999/.test(await p.innerText('#listaEmitidosWrap')), 'y dice cuál no apareció');

  busquedas.length = 0;
  await p.fill('#buscarEmitidos', 'Erika Prueba, Alejandra Prueba');
  await p.waitForTimeout(900); await esperarFilas(2);
  ok(await filas() === 2 && busquedas.length === 2, `dos nombres separados por coma → dos búsquedas y dos filas ${JSON.stringify(busquedas)}`);

  busquedas.length = 0;
  await p.fill('#buscarEmitidos', 'Erika Prueba');
  await p.waitForTimeout(900);
  ok(busquedas.length === 1 && busquedas[0] === 'Erika Prueba', `un nombre con espacio sigue siendo una sola búsqueda ${JSON.stringify(busquedas)}`);

  await p.fill('#buscarEmitidos', '');
  await p.waitForTimeout(900); await esperarFilas(4);
  const boton = p.locator('#listaEmitidosWrap [data-pdf-emitido]').first();
  ok(await boton.count() === 1 && /PDF/.test(await boton.innerText()), 'cada certificado vigente trae su botón «⬇ PDF»');
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), boton.click()]);
  await d.saveAs(path.join(tmp, 'fila.pdf'));
  const info = pdfinfo(path.join(tmp, 'fila.pdf'));
  ok(/\.pdf$/.test(d.suggestedFilename()) && (!info || /Pages:\s+1/.test(info)), `el botón baja un PDF de una página («${d.suggestedFilename()}»${info ? '' : ', sin pdfinfo para contarlas'})`);
  await ctx.close();

  // ── La página pública de verificación.
  const v = await contexto(nav, { viewport: { width: 390, height: 844 }, RPC: RPC_PUBLICO, acceptDownloads: true });
  const q = await v.newPage();
  q.on('pageerror', (e) => errores.push(`verificar: ${e}`));
  await q.goto(`${srv.url}/certificados/verificar.html?c=00000000-0000-4000-8000-0000000000c1`, { waitUntil: 'networkidle' });
  await q.waitForSelector('#lamina img', { timeout: 60000 });
  ok(/Descargar PDF/.test(await q.innerText('#btnBajar')), 'el botón dice «Descargar PDF»');
  const [d2] = await Promise.all([q.waitForEvent('download', { timeout: 30000 }), q.click('#btnBajar')]);
  await d2.saveAs(path.join(tmp, 'verificar.pdf'));
  const info2 = pdfinfo(path.join(tmp, 'verificar.pdf'));
  ok(d2.suggestedFilename() === 'Diploma_de_prueba_Erika_Prueba.pdf', `baja un PDF con el título y el nombre («${d2.suggestedFilename()}»)`);
  if (info2) ok(/Pages:\s+1/.test(info2) && /900 x 1272\.75/.test(info2), `una página del tamaño de la lámina (${(/Page size:\s+(.*)/.exec(info2) || [])[1]})`);
  const sobra = await q.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
  ok(sobra <= 0, `la página de verificación no se sale a lo ancho en el teléfono (${sobra}px)`);
  await v.close();

  await nav.close(); srv.cerrar();
  fs.rmSync(tmp, { recursive: true, force: true });
  ok(errores.length === 0, 'sin errores en la consola ' + (errores.length ? JSON.stringify(errores) : ''));
  fin();
})().catch((e) => { console.error('✗', e); process.exit(1); });
