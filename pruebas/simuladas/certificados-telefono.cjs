// La pantalla de certificados del equipo, en el teléfono y en el ordenador.
//   node pruebas/simuladas/certificados-telefono.cjs [carpeta-para-capturas]
// Con la base simulada. Mira que nada se salga a lo ancho, que el selector de
// archivo quepa y que ninguna celda se parta letra por letra.
const { abrirServidor, contexto, lanzar, marcador, angostas } = require('./comun.cjs');
const OUT = process.argv[2];
const LARGA = 'DIPLOMAS EDITABLE 2026 DIPLOMADO CEM_agosto_INTELIGENCIA ARTIFICIAL';
const cert = (i, nombre, ced, estado = 'vigente') => ({ id: `c${i}`, estado, plantilla_nombre: i % 2 ? LARGA : 'DIPLOMAS EDITABLE 2026 DIPLOMADO CEM_agosto',
  created_at: `2026-08-2${i % 2}T14:30:00Z`, reemplaza_a: null, datos: { Fecha: '27 de Junio de 2026', Nombre: nombre, cedula: ced } });
const RPC = {
  list_cert_templates_light: () => [{ id: 't1', nombre: 'DIPLOMAS EDITABLE 2026 DIPLOMADO CEM_agosto' }, { id: 't2', nombre: LARGA }],
  get_cert_template: (a) => [{ id: a.p_id, nombre: 'x', config: {} }],
  list_cert_carpetas: () => [],
  list_cert_certificates: () => [cert(1, 'Erika Gonzalez', '18.930.641'), cert(2, 'Vilmary Figuera', '30.021.025'), cert(3, 'Yeimar Briceño', '17.598.330', 'revocado'), cert(4, 'Alejandra Castillo', '31.178.228')],
  list_cert_lotes: () => [{ lote_id: 'l1', nombre: 'Marketing · Grupo del 14/08/2026', nota: 'Una nota del grupo', personas: 12, plantillas: 8, cuantos: 96, vigentes: 96, emitido_en: '2026-08-14T12:00:00Z' }],
};
const { ok, fin } = marcador();

(async () => {
  const srv = await abrirServidor();
  const nav = await lanzar();
  const errores = [];
  for (const [vp, n] of [[{ width: 390, height: 844 }, 'teléfono'], [{ width: 1280, height: 900 }, 'ordenador']]) {
    const ctx = await contexto(nav, { viewport: vp, conSesion: true, RPC });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errores.push(`${n}: ${e}`));
    await p.goto(`${srv.url}/plataforma/admin/certificados-plantillas.html`, { waitUntil: 'networkidle' });
    await p.waitForSelector('#listaEmitidosWrap table', { timeout: 30000 });
    // Una importación pegada, para ver también la vista previa.
    await p.fill('#pasteData', 'Nombre\tcedula\tFecha\nVilmary Figuera\t30.021.025\tAgosto de 2026\nAlejandra Castillo\t31.178.228\tAgosto de 2026');
    await p.click('#btnParsePaste');
    await p.waitForTimeout(800);
    const r = await p.evaluate((fn) => {
      const angostas = new Function(`return (${fn})`)();
      const file = document.querySelector('#inputXlsx').getBoundingClientRect();
      return { sobra: document.scrollingElement.scrollWidth - innerWidth, ancho: innerWidth, fileDerecha: Math.round(file.right),
        malos: [...angostas('#listaEmitidosWrap td'), ...angostas('#listaLotesWrap td'), ...angostas('#previewTableWrap td')],
        botonPortal: (() => { const b = document.querySelector('.page-head .actions .btn'); return b ? Math.round(b.getBoundingClientRect().width) : -1; })() };
    }, angostas.toString());
    ok(r.sobra <= 0, `${n}: nada se sale a lo ancho (${r.sobra}px)`);
    ok(r.fileDerecha <= r.ancho, `${n}: el selector de archivo cabe (${r.fileDerecha}/${r.ancho})`);
    ok(r.malos.length === 0, `${n}: ninguna celda partida letra por letra ${r.malos.length ? JSON.stringify(r.malos.slice(0, 6)) : ''}`);
    // Los estilos del generador no se cuelan en el portal: sus botones de
    // cabecera no se estiran a todo lo ancho.
    if (n === 'teléfono' && r.botonPortal > 0) ok(r.botonPortal < r.ancho - 40, `${n}: el botón de la cabecera del portal no ocupa todo el ancho (${r.botonPortal}px)`);
    if (OUT) {
      const f = n === 'teléfono' ? 'telefono' : 'ordenador';
      await p.locator('#listaEmitidosWrap').screenshot({ path: `${OUT}/certificados-${f}-emitidos.png` });
      await p.locator('#listaLotesWrap').screenshot({ path: `${OUT}/certificados-${f}-grupos.png` });
    }
    await ctx.close();
  }
  await nav.close(); srv.cerrar();
  ok(errores.length === 0, 'sin errores en la consola ' + (errores.length ? JSON.stringify(errores.slice(0, 5)) : ''));
  fin();
})().catch((e) => { console.error('✗', e); process.exit(1); });
