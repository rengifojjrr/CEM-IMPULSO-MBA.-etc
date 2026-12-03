// El recibo de una donación por ACH a la que le falta confirmar la cuenta.
//   node pruebas/simuladas/recibo-verificar.cjs [carpeta-para-capturas]
// Con la base simulada: «falta un paso» con y sin enlace, en español, en
// inglés y en el teléfono; y que sin los campos nuevos siga diciendo «en camino».
const { abrirServidor, contexto, lanzar, marcador } = require('./comun.cjs');
const OUT = process.argv[2];
const CLAVE = 'clave-de-prueba-0123456789abcdef';
const base = { hay: true, estado: 'iniciada', idioma: 'es', numero: 'DON-000099', procesando: true };
const CASOS = {
  codigo: { ...base, verificando: true, verificar_url: 'https://payments.stripe.com/microdeposit/pacs_prueba', verificar_llegada: '2026-12-07', verificar_tipo: 'descriptor_code' },
  montos: { ...base, idioma: 'en', verificando: true, verificar_url: 'https://payments.stripe.com/microdeposit/pacs_prueba', verificar_llegada: '2026-12-07', verificar_tipo: 'amounts' },
  sinEnlace: { ...base, verificando: true, verificar_url: null, verificar_llegada: null, verificar_tipo: 'descriptor_code' },
  ajeno: { ...base, verificando: true, verificar_url: 'https://ejemplo.com/phish', verificar_llegada: '2026-12-07', verificar_tipo: 'descriptor_code' },
  camino: { ...base },
};
const { ok, fin } = marcador();

(async () => {
  const srv = await abrirServidor();
  const nav = await lanzar();
  const errores = [];
  const ver = async (caso, vp = { width: 1280, height: 900 }) => {
    let preguntas = 0;
    const ctx = await contexto(nav, { viewport: vp, RPC: { cem_beca_recibo: () => { preguntas++; return CASOS[caso]; } } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errores.push(`${caso}: ${e}`));
    await p.goto(`${srv.url}/plataforma/recibo.html?r=${CLAVE}`, { waitUntil: 'networkidle' });
    await p.waitForFunction(() => !/Cargando|Loading/i.test(document.querySelector('#saludo h1')?.textContent || 'Cargando'), null, { timeout: 15000 });
    const r = await p.evaluate(() => ({
      h1: document.querySelector('#saludo h1').textContent,
      texto: document.querySelector('#saludo').innerText,
      pasos: [...document.querySelectorAll('#saludo ol li')].map((li) => li.textContent),
      enlace: document.querySelector('#saludo a.btn') && { href: document.querySelector('#saludo a.btn').href, target: document.querySelector('#saludo a.btn').target, rel: document.querySelector('#saludo a.btn').rel },
      otraVez: !!document.querySelector('#bOtraVez'),
      hoja: document.querySelector('#hoja').hidden, acciones: document.querySelector('#acciones').hidden,
      sobra: document.scrollingElement.scrollWidth - innerWidth,
    }));
    return { p, ctx, r, preguntas: () => preguntas };
  };

  // Español, con código «SM» y enlace.
  let { p, ctx, r, preguntas } = await ver('codigo');
  ok(/Falta un paso/.test(r.h1), `ES: el título dice qué falta («${r.h1}»)`);
  ok(r.pasos.length === 3, `ES: tres pasos (${r.pasos.length})`);
  ok(/Hacia el lunes 7 de diciembre/.test(r.pasos[0]) && /0,01/.test(r.pasos[0]) && /«SM»/.test(r.pasos[0]), `ES: cuándo llega y qué buscar («${r.pasos[0]}»)`);
  ok(/código/.test(r.pasos[1]) && /10 días/.test(r.pasos[2]), 'ES: escribir el código y los 10 días');
  ok(r.enlace && r.enlace.href.startsWith('https://payments.stripe.com/') && r.enlace.target === '_blank' && /noopener/.test(r.enlace.rel), 'ES: el botón lleva a Stripe, en otra pestaña y sin opener');
  ok(r.otraVez && r.hoja && r.acciones, 'ES: «Volver a comprobar», y sin hoja de recibo ni botones de PDF');
  if (OUT) await p.screenshot({ path: `${OUT}/recibo-verificar-es.png`, fullPage: true });
  const antes = preguntas();
  await p.click('#bOtraVez');
  await p.waitForTimeout(600);
  ok(preguntas() === antes + 1, '«Volver a comprobar» vuelve a preguntar a la base');
  await ctx.close();

  // Inglés (lo pide la donación), con dos montos.
  ({ p, ctx, r } = await ver('montos'));
  ok(/One step left/.test(r.h1) && /Around Monday, December 7,/.test(r.pasos[0]) && /ACCTVERIFY/.test(r.pasos[0]) && /two amounts/.test(r.pasos[1]), `EN: dos depósitos y sus montos («${r.pasos[0]}»)`);
  ok(/Confirm my account in Stripe/.test(r.enlace ? r.texto : ''), 'EN: el botón en inglés');
  await ctx.close();

  // Sin enlace todavía: se dice dónde está.
  ({ ctx, r } = await ver('sinEnlace'));
  ok(!r.enlace && /correo que te manda Stripe/.test(r.texto) && /En 1 o 2 días hábiles/.test(r.pasos[0]), 'sin enlace ni fecha: «en 1 o 2 días» y «el enlace está en el correo de Stripe»');
  await ctx.close();

  // Un enlace que no es de Stripe no se convierte en botón.
  ({ ctx, r } = await ver('ajeno'));
  ok(!r.enlace && !/ejemplo\.com/.test(r.texto), 'un enlace que no es de Stripe no se enseña');
  await ctx.close();

  // Sin los campos nuevos (la base de antes): «en camino», como siempre.
  ({ ctx, r } = await ver('camino'));
  ok(/en camino/.test(r.h1) && r.pasos.length === 0, `sin los campos nuevos sigue «en camino» («${r.h1}»)`);
  await ctx.close();

  // En el teléfono: nada se sale y el botón cabe.
  ({ p, ctx, r } = await ver('codigo', { width: 390, height: 844 }));
  const boton = await p.evaluate(() => { const b = document.querySelector('#saludo a.btn').getBoundingClientRect(); return { der: b.right, ancho: innerWidth }; });
  ok(r.sobra <= 0 && boton.der <= boton.ancho, `teléfono: nada se sale (sobra ${r.sobra}px, botón hasta ${Math.round(boton.der)}/${boton.ancho})`);
  if (OUT) await p.screenshot({ path: `${OUT}/recibo-verificar-telefono.png`, fullPage: true });
  await ctx.close();

  await nav.close(); srv.cerrar();
  ok(errores.length === 0, 'sin errores en la consola ' + (errores.length ? JSON.stringify(errores) : ''));
  fin();
})().catch((e) => { console.error('✗', e); process.exit(1); });
