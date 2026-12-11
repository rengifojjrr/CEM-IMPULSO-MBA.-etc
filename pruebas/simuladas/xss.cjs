// Seguridad, punto 11: lo que escribe una persona se ve como texto, nunca se ejecuta.
//   node pruebas/simuladas/xss.cjs
// Con la base simulada: los nombres, cursos, notas y datos de un diploma
// vienen con un script dentro, y se comprueba en tres pantallas —la
// verificación pública de un diploma, la lista del equipo y el recibo de una
// donación— y en el tablero de proyectos que el script no corre y que el texto
// se ve tal cual.
const { abrirServidor, contexto, lanzar, marcador } = require('./comun.cjs');

const MALO = '<img src=x onerror="window.__xss=(window.__xss||0)+1"><script>window.__xss=(window.__xss||0)+1</script>';
const malo = (s) => `${s} ${MALO}`;
const DATOS = { Nombre: malo('Ana'), cedula: '11.111.111', Curso: malo('Marketing'), Fecha: malo('Agosto de 2026') };
const FONDO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
const CERT = { id: 'c1', estado: 'vigente', entidad_emisora: malo('CEM'), titulo: malo('Diploma'), emitido_en: '2026-08-20T14:30:00Z',
  created_at: '2026-08-20T14:30:00Z', reemplaza_a: null, plantilla_nombre: malo('Plantilla'), datos: DATOS };
const PANTALLAS = [
  { nombre: 'verificación pública de un diploma', url: '/certificados/verificar.html?c=00000000-0000-4000-8000-0000000000c1', espera: '#datos dd',
    RPC: { get_certificado_publico: () => [CERT], cert_publico_para_dibujar: () => [{ ...CERT, config: { background: FONDO, bgWidth: 600, bgHeight: 400, fields: [] } }] } },
  { nombre: 'certificados del equipo', url: '/plataforma/admin/certificados-plantillas.html', espera: '#listaEmitidosWrap td.datos', conSesion: true,
    RPC: { list_cert_templates_light: () => [{ id: 't1', nombre: malo('Plantilla') }], get_cert_template: () => [{ id: 't1', nombre: malo('Plantilla'), config: {} }],
      list_cert_carpetas: () => [], list_cert_certificates: () => [CERT],
      list_cert_lotes: () => [{ lote_id: 'l1', nombre: malo('Grupo'), nota: malo('Nota'), personas: 1, plantillas: 1, cuantos: 1, vigentes: 1, emitido_en: '2026-08-14T12:00:00Z' }] } },
  { nombre: 'recibo de una donación', url: '/plataforma/recibo.html?r=clave-de-prueba-0123456789abcdef', espera: '#hoja:not([hidden])',
    RPC: { cem_beca_recibo: () => ({ hay: true, estado: 'confirmada', idioma: 'es', numero: 'DON-000001', fecha: '2026-12-01', monto: 25, moneda: 'USD',
      metodo: 'tarjeta', referencia: malo('pi_1'), paquete: malo('Paquete'), anonima: false, nombre: malo('Ana'), organizacion: malo('Empresa'),
      pais: malo('VE'), con_correo: true, recurrente: false, nota: malo('Gracias') }) } },
  // El tablero de proyectos: cualquiera con el enlace puede editar un proyecto,
  // y cualquiera puede crear uno y mandar su enlace. Se abre con la sesión del
  // equipo puesta, que es lo que un script colado podría llevarse.
  { nombre: 'tablero de proyectos', url: '/proyectos.html?p=00000000-0000-4000-8000-0000000000a1', espera: '#board .card', conSesion: true,
    RPC: { upsert_pm_project: () => ({}), log_pm_project_event: () => null,
      get_pm_project: () => [{ id: '00000000-0000-4000-8000-0000000000a1', meta: { nombre: malo('Proyecto'), cliente: malo('Cliente'), fuente: malo('Fuente') },
        project_state: {
          fases: [{ id: `f1" onmouseover="window.__xss=1" x="`, nombre: malo('Etapa'), entregables: malo('Entregable'), puertaDeSalida: malo('Puerta') }],
          tareas: [{ id: `T-1" onfocus="window.__xss=1" autofocus tabindex="0" x="`, titulo: malo('Tarea'), etapa: `f1" onmouseover="window.__xss=1" x="`,
            modulo: malo('Módulo'), zona: 'tablero', estado: MALO, prioridad: MALO, responsable: malo('Ana') }],
          modulosExtra: [], snapshotOriginal: null, vistaPrevia: null } }] } },
];
const { ok, fin } = marcador();

(async () => {
  const srv = await abrirServidor();
  const nav = await lanzar();
  for (const p of PANTALLAS) {
    const ctx = await contexto(nav, { viewport: { width: 1280, height: 900 }, conSesion: !!p.conSesion, RPC: p.RPC });
    const pag = await ctx.newPage();
    let dialogos = 0;
    pag.on('dialog', (d) => { dialogos++; d.dismiss(); });
    await pag.goto(srv.url + p.url, { waitUntil: 'networkidle' });
    await pag.waitForSelector(p.espera, { timeout: 30000 });
    await pag.waitForTimeout(600);
    const r = await pag.evaluate(() => ({
      corrio: window.__xss || 0,
      // Ningún elemento con un manejador sacado de los datos, ni un <script> metido por ellos.
      inyectados: document.querySelectorAll('img[onerror], [onerror*="__xss"], [onmouseover], [onfocus], script:not([src])').length
        - [...document.querySelectorAll('script:not([src])')].filter((s) => !s.textContent.includes('__xss')).length,
      seVeComoTexto: document.body.innerText.includes('onerror='),
    }));
    ok(r.corrio === 0 && dialogos === 0, `${p.nombre}: el script de los datos no corre`);
    ok(r.inyectados === 0, `${p.nombre}: no se cuela ninguna etiqueta de los datos (${r.inyectados})`);
    ok(r.seVeComoTexto, `${p.nombre}: el texto se ve tal cual, como texto`);
    await ctx.close();
  }
  await nav.close(); srv.cerrar();
  fin();
})().catch((e) => { console.error('✗', e); process.exit(1); });
