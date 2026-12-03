// La regla general de styles.css para las tablas del panel en el teléfono:
//   node pruebas/simuladas/tarjetas-telefono.cjs [carpeta-para-capturas]
// Una celda con varias piezas (varias líneas, un chip y un enlace, botones)
// va con su etiqueta encima en vez de partirse letra por letra.
const { abrirServidor, lanzar, marcador, angostas } = require('./comun.cjs');
const OUT = process.argv[2];
const { ok, fin } = marcador();

(async () => {
  const srv = await abrirServidor();
  const nav = await lanzar();
  const p = await nav.newPage({ viewport: { width: 390, height: 900 } });
  await p.goto(`${srv.url}/pruebas/simuladas/tarjetas-telefono.html`, { waitUntil: 'networkidle' });
  const r = await p.evaluate((fn) => {
    const angostas = new Function(`return (${fn})`)();
    const td = (col) => document.querySelector(`td[data-col="${col}"]`);
    return { malos: angostas('td'), sobra: document.scrollingElement.scrollWidth - innerWidth,
      fila: getComputedStyle(document.querySelector('tbody tr')).display,
      datos: getComputedStyle(td('Datos')).display, estado: getComputedStyle(td('Estado')).display,
      monto: getComputedStyle(td('Monto')).display, etiquetaDatos: getComputedStyle(td('Datos'), '::before').display };
  }, angostas.toString());
  ok(r.fila === 'block', `cada fila es una tarjeta (${r.fila})`);
  ok(r.datos === 'block' && r.estado === 'block' && r.etiquetaDatos === 'block', 'una celda con varias piezas lleva la etiqueta encima');
  ok(r.monto !== 'block', `una celda sencilla sigue en una línea con su etiqueta (${r.monto})`);
  ok(r.malos.length === 0, `nada partido letra por letra ${r.malos.length ? JSON.stringify(r.malos) : ''}`);
  ok(r.sobra <= 0, `nada se sale a lo ancho (${r.sobra}px)`);
  if (OUT) await p.screenshot({ path: `${OUT}/tarjetas-telefono.png`, fullPage: true });
  await nav.close(); srv.cerrar();
  fin();
})().catch((e) => { console.error('✗', e); process.exit(1); });
