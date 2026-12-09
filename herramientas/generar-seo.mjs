/* Las páginas que Google puede leer.
   ═══════════════════════════════════════════════════════════════════════════
   El problema que resuelve esto, medido antes de escribir una línea:

     · `plataforma/curso.html` tenía TREINTA caracteres de texto en el HTML.
       Todo lo demás lo pintaba JavaScript leyendo la base. Un buscador que no
       ejecuta JavaScript —y aunque lo ejecute, lo hace más tarde y peor— veía
       «Temario Profesor Certificación» y nada más.
     · Las direcciones eran `curso.html?id=3943e5b1-41ae-4866-…`. Ni una
       palabra de lo que se enseña, y la misma dirección base para los ocho
       programas, con el mismo <title> y la misma descripción.
     · No había sitemap ni robots.txt. En vivo daban 404.

   Un sitio en GitHub Pages no puede armar la página en el servidor, porque no
   hay servidor. Así que se arma ANTES: este programa lee los cursos publicados
   y escribe un archivo HTML por cada uno, con el texto dentro. Nada de trucos:
   la página que ve el buscador es exactamente la que ve una persona.

   Se ejecuta con:  node herramientas/generar-seo.mjs

   No necesita ninguna clave secreta. Un anónimo ya puede leer los cursos
   publicados —está comprobado contra la base, no supuesto— porque son
   justamente lo que el catálogo público enseña a quien no ha entrado. Por eso
   la tarea automática no pide configurar nada.

   Lo que escribe, todo dentro del repositorio:
     /programas/index.html      el catálogo, enlazando cada programa
     /programas/<nombre>.html   una página por programa
     /sitemap.xml               con su fecha de última modificación
     /robots.txt
*/

import { writeFile, readFile, mkdir, readdir, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { traerTemario, traerConvocatoria, traerConvocatorias } from './temario.mjs';
import { CONTORNOS } from '../plataforma/assets/paises-contornos.js';
import { paisNombre, paisBandera } from '../plataforma/assets/paises.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITIO = 'https://escuelacem.com';

/* La tarjeta que se ve cuando alguien pega un enlace en WhatsApp o en X.
   Va absoluta porque quien la pide no es el navegador de nadie: es un robot
   que recibe el HTML suelto y no sabe desde dónde resolver una ruta relativa.
   Antes, un programa sin portada propia salía sin imagen y con la tarjeta
   pequeña; ahora al menos sale la de la escuela. */
const TARJETA = `${SITIO}/plataforma/assets/compartir.png`;
/* El código de Search Console. Vacío hasta que lo den; en cuanto esté, se pega
   aquí y sale solo en la portada.
   ═══════════════════════════════════════════════════════════════════════════
   Qué es: una cadena que Google entrega para comprobar que quien dice ser dueño
   del dominio lo es. Se enseña, Google la lee, y a partir de ahí deja ver qué
   páginas tiene indexadas, por qué búsquedas sale el sitio y qué errores
   encuentra al rastrear. Sin eso no hay forma de saberlo: sólo buscar a mano y
   suponer.

   NO es un secreto, y por eso vive aquí y no en las variables de entorno: va
   escrita en el HTML de la portada, a la vista de cualquiera que mire el
   código fuente. Es lo contrario de una clave —sirve para identificar, no para
   dar acceso—, así que puede ir en un repositorio público sin problema.

   Sólo hace falta en la portada: la propiedad que se verifica es
   https://escuelacem.com/, y es ahí donde Google la busca. */
const VERIFICACION_GOOGLE = '';

const BASE = 'https://vajbsfgojtunamhrzrpf.supabase.co';
const CLAVE = 'sb_publishable_Xljd7Ep1GxBXSPp5F4A1hg_Qg-iESzl';

/* La versión de los archivos compartidos se LEE de una pantalla que ya existe,
   no se escribe aquí.
   ───────────────────────────────────────────────────────────────────────────
   La escribí a mano primero y estaba mal: `versionar-assets.mjs` recorre las
   pantallas y les cambia el número, pero una constante en este archivo no la
   toca nadie. La primera vez que se versionara, las páginas generadas se
   quedarían pidiendo una hoja de estilos vieja —y la comprobación de que todas
   las pantallas van con la misma versión empezaría a fallar sin que la causa
   se pareciera al efecto. */
const VERSION_ASSETS = (() => {
  const donde = join(RAIZ, 'plataforma', 'inicio.html');
  const hallado = readFileSync(donde, 'utf8').match(/styles\.css\?v=([\w.-]+)/);
  if (!hallado) throw new Error(`No encuentro la versión de los assets en ${donde}.`);
  return hallado[1];
})();

/* La escuela, una vez, para no repetirla en cada página ni que se separen. */
const ESCUELA = {
  nombre: 'CEM International',
  /* CEM es Centro Educativo Multigeneracional. Hasta el 28 de octubre de 2026
     aquí ponía «Centro de Estudios de Marketing», que no es lo que significa. */
  nombreLargo: 'CEM · Centro Educativo Multigeneracional',
  descripcion: 'Centro Educativo Multigeneracional en Caracas, Venezuela: formación práctica en '
    + 'marketing, negocios, inteligencia artificial y tecnología, con certificado verificable.',
  fundada: '2016',
  ciudad: 'Caracas',
  /* Miranda, no Distrito Capital. Aquí había una suposición mía y estaba mal.
     ─────────────────────────────────────────────────────────────────────────
     Caracas está repartida entre dos entidades: el municipio Libertador es
     Distrito Capital, y Chacao, Baruta, El Hatillo y Sucre son estado Miranda.
     Yo había puesto Distrito Capital por ser lo más común, sin que nadie me lo
     hubiera dicho. El dato de la casa es Miranda, y cuadra con el código
     postal: el 1060 cae del lado de Miranda. */
  /* 2.4 · El primer pantallazo es sólo texto, y de las seis referencias
     ninguna lo deja así: Skool pone vídeo de Loom, Domestika tráiler, Hotmart
     ilustración a media pantalla. El hueco está hecho y VACÍO a propósito: no
     hay ni una foto de una clase ni del certificado en el repositorio, y una
     imagen de archivo de gente sonriendo con un portátil dice justo lo
     contrario de lo que vende esta escuela.

     Para encenderlo basta poner aquí la ruta de una imagen —lo más barato de
     producir y lo que más movería es un vídeo de 60-90 segundos del director,
     o una foto real de una clase o de un certificado en la mano— y su texto
     alternativo. La portada la coloca sola. */
  /* Dos afirmaciones de la institución, no de la base (22 de octubre de 2026).
     ─────────────────────────────────────────────────────────────────────────
     La base cuenta lo que pasó por esta plataforma —unas 130 personas con
     certificado—; la escuela existe desde 2016 y ha graduado a muchas más
     antes de que la plataforma existiera. El dueño da la cifra de más de
     4.000 graduados, y es la que se publica: enseñar las dos en la misma
     página sería contradecirse. Igual con las alianzas y el aval: los dos
     textos son del dueño, con sus palabras. El nombre de la universidad
     aliada queda pendiente hasta confirmar el oficial (docs/lo-que-falta.md):
     cuando lo esté, se nombra aquí y en la portada. */
  graduados: '4.000',
  alianzas: 'Asociaciones estratégicas en Estados Unidos',
  aval: 'Diplomas certificados en Estados Unidos',
  heroImagen: '',
  heroImagenAlt: '',
  region: 'Miranda',
  codigoPostal: '1060',
  pais: 'VE',
  paisNombre: 'Venezuela',
  /* Hasta dónde se afina la dirección: ciudad, código postal y estado. Calle no.
     ─────────────────────────────────────────────────────────────────────────
     «Caracas 1060, Miranda, Venezuela» es localidad + código postal + estado.
     Es un dato real y se pone entero. Lo que NO es, es una dirección de calle:
     no dice avenida, ni edificio, ni piso. Así que `streetAddress` sigue sin
     ponerse, porque rellenarlo con «Caracas 1060» sería meter la localidad en
     el campo de la calle y eso Google lo lee como una dirección mal formada.

     Tampoco va `geo` con coordenadas: un código postal cubre un barrio entero,
     y sacar de ahí una latitud y una longitud exactas sería fingir precisión
     que no tengo. Para una ficha de Google Business —la del mapa, con el
     alfiler— hace falta la calle; con esto no se puede abrir todavía.

     Lo que sí es cierto y comprobable está además en cada certificado emitido:
     los 521 llevan escrito «Caracas» como lugar de emisión. */
};

const HOY = new Date().toISOString().slice(0, 10);

// ── utilidades ────────────────────────────────────────────────────────────

const esc = (t) => String(t ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');

/** El texto de un párrafo, sin etiquetas y de un solo renglón. */
const plano = (t) => String(t ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

/** Recorta sin cortar una palabra por la mitad. Las descripciones que Google
 *  enseña se cortan sobre los 155 caracteres; cortar a mitad de palabra se ve. */
function recortar(t, tope = 155) {
  const s = plano(t);
  if (s.length <= tope) return s;
  const corte = s.slice(0, tope - 1);
  return corte.slice(0, corte.lastIndexOf(' ')).replace(/[,;:.\s]+$/, '') + '…';
}

/** El primer título de la lista que quepa entero, en vez de recortar el último.
 *  ───────────────────────────────────────────────────────────────────────────
 *  `recortar` está bien para una descripción, donde lo que sobra es relleno.
 *  Para un título no: lo que va al final es «| CEM», y recortar se come justo
 *  eso — la marca, que es lo único que no se puede perder. «Instagram y TikTok
 *  para negocios en Caracas · Módulo 4 de 8 | CEM» son 64 caracteres y salía
 *  «…Módulo 4 de 8…», sin CEM y con puntos suspensivos.
 *
 *  Así que en lugar de cortar por donde caiga, se dan varias formas del mismo
 *  título de más larga a más corta y se coge la primera que entre. Lo que se
 *  suelta primero es lo prescindible («de 8»), y sólo al final lo que se
 *  teclea de verdad («en Caracas»). Si ni la más corta cabe —un nombre de
 *  módulo larguísimo—, entonces sí se recorta, pero eso ya es el último cartucho. */
function tituloQueQuepa(variantes, tope = 60) {
  for (const v of variantes) if (plano(v).length <= tope) return plano(v);
  return recortar(variantes[variantes.length - 1], tope + 2);
}

/** «Marketing Digital Avanzado» → «marketing-digital-avanzado».
 *  Sin tildes ni eñes: una dirección con caracteres escapados (%C3%B1) se ve
 *  fea al compartirla y se rompe al copiarla a mano. */
function apodo(texto) {
  return String(texto ?? '')
    .replace(/[ñÑ]/g, 'n')
    // Se separa la letra de su tilde y se tira la tilde. El rango va escrito
    // en escapes y no con los caracteres sueltos: son invisibles en un editor
    // y cualquier copiado los pierde sin que se note.
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70) || 'programa';
}

async function traer(ruta) {
  const res = await fetch(`${BASE}/rest/v1/${ruta}`, {
    headers: { apikey: CLAVE, Authorization: `Bearer ${CLAVE}` },
  });
  if (!res.ok) throw new Error(`La base contestó ${res.status} a ${ruta}: ${await res.text()}`);
  return res.json();
}

// ── cómo se lee cada campo ────────────────────────────────────────────────

const MODALIDAD = {
  online: 'En línea, a tu ritmo',
  en_vivo: 'Clases en vivo',
  presencial: 'Presencial',
  hibrido: 'Híbrido: en vivo y grabado',
};
/* Lo que entiende schema.org, que no es lo mismo que lo que entiende una
   persona. «en_vivo» es en línea para Google —el alumno no se desplaza— y eso
   es lo que hay que decirle, aunque en la página se lea «clases en vivo». */
const MODALIDAD_SCHEMA = {
  online: 'Online', en_vivo: 'Online', presencial: 'Onsite', hibrido: 'Blended',
};
const NIVEL = { basico: 'Básico', intermedio: 'Intermedio', avanzado: 'Avanzado' };
const TIPO = {
  masterclass: 'Masterclass', curso: 'Curso', programa: 'Programa',
  diplomado: 'Diplomado', maestria: 'Maestría',
};

const dinero = (n, moneda) => {
  const v = Number(n) || 0;
  const simbolo = { EUR: '€', USD: '$', VES: 'Bs.' }[moneda] || moneda || '';
  return `${v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${simbolo}`.trim();
};

// ── el esqueleto compartido ───────────────────────────────────────────────

/* La cabecera se escribe AQUÍ, en el HTML, y no la pinta JavaScript como en el
   resto del sitio. Es a propósito: son los enlaces por los que un buscador
   recorre el sitio, y unos enlaces que sólo existen después de ejecutar
   JavaScript son enlaces que puede no llegar a ver. */
const cabecera = (activa) => `
<header class="pub-header estatica">
  <div class="pub-inner">
    ${/* La marca y «Inicio» apuntan a «/», no a /plataforma/inicio.html. Estos
          son los enlaces por los que un buscador recorre el sitio y por los que
          reparte autoridad: mandarlos a la dirección larga era regalarle la
          fuerza de la portada a una subcarpeta. */''}
    ${/* El birrete, y no un icono de la tipografía de Google.
          Los iconos de esta casa son ligaduras: si esa fuente tarda o no
          llega, en el sitio de la marca se lee la palabra «account_balance».
          En una página cualquiera es feo; en la portada del dominio, y encima
          la primera vez que alguien llega desde Google, es otra cosa. El
          favicon es un SVG de la casa, pesa nada y no depende de nadie. */''}
    <a class="pub-brand" href="${SITIO}/">
      ${/* `fetchpriority="high"` y NO `loading="lazy"`: esta imagen está en lo
            primero que se ve, y diferir algo que está arriba del todo retrasa
            justo lo que Google mide como Largest Contentful Paint. El lazy es
            para lo que hay que bajar a buscar. Lleva sus medidas para que el
            texto de al lado no dé un salto cuando llega. */''}
      ${/* Con marca de versión, como los <link rel="icon">. Sin ella el navegador
            seguía enseñando el logotipo VIEJO en la cabecera —la «E» sobre negro—
            aunque el archivo del servidor ya fuera el birrete: una imagen guardada
            sólo se vuelve a pedir si cambia su dirección. Se vio en pantalla. */''}
      <img src="${SITIO}/plataforma/assets/favicon.svg?v=${VERSION_ICONO}" alt=""
           width="22" height="22"
           style="vertical-align:-4px" decoding="async" fetchpriority="high"> ${ESCUELA.nombre}</a>
    <nav id="pubNav">
      <a href="${SITIO}/"${activa === 'inicio' ? ' class="on"' : ''}>Inicio</a>
      <a href="${SITIO}/programas/"${activa === 'programas' ? ' class="on"' : ''}>Programas</a>
      <a href="${SITIO}/plataforma/nosotros.html">Quiénes somos</a>
      <a href="${SITIO}/plataforma/servicios.html">Más servicios</a>
      <a href="${SITIO}/plataforma/verificar.html">Verificar certificado</a>
      <a href="${SITIO}/plataforma/becas.html">Becas</a>
      <a href="${SITIO}/preguntas-frecuentes.html"${activa === 'preguntas' ? ' class="on"' : ''}>Preguntas</a>
    </nav>
    <div class="pub-cta">
      ${botonTema('ini-tema-escritorio')}
      <a class="btn outline sm" href="${SITIO}/plataforma/index.html">Iniciar sesión</a>
      <a class="btn sm" href="${SITIO}/plataforma/index.html?registro=1">Registrarse</a>
    </div>
    ${/* El botón del menú en el teléfono. Va el último en el marcado y se
          coloca con `order`, igual que en la cabecera que monta app.js: quien
          navega con teclado o lector de pantalla debe encontrar antes la marca
          y los enlaces; en la pantalla, en cambio, el botón cae a la derecha.

          Las tres rayas van en un SVG y NO en la tipografía de iconos, por lo
          mismo que el birrete de aquí arriba: los iconos de Google son
          ligaduras, y si esa fuente tarda o no llega, dentro de un botón de 42
          píxeles se lee la palabra «menu». Un SVG viene con la página y no
          depende de nadie.

          Nace `hidden` a propósito. Estas páginas no cargan app.js, así que si
          el JavaScript de abajo no llega a correr —o está desactivado— el
          botón no existe y el menú se queda partido en dos renglones, que es
          como estaba y funciona sin nada. Un botón visible que no abre nada
          sería peor que no tener botón. */''}
    ${botonTema('ini-tema-movil')}
    <button type="button" class="pub-menu-btn" id="pubMenu" hidden
      aria-expanded="false" aria-controls="pubNav" aria-label="Abrir el menú">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path class="raya sup" d="M4 7h16"></path>
        <path class="raya med" d="M4 12h16"></path>
        <path class="raya inf" d="M4 17h16"></path>
      </svg></button>
  </div>
</header>`;

/* El botón de contacto, también en las páginas generadas.
   ═══════════════════════════════════════════════════════════════════════════
   Las pantallas de /plataforma/ montan `montarContactoPublico()` y llevan su
   botón flotante desde hace tiempo. Éstas no: no cargan app.js. O sea que las
   24 páginas que más visitas reciben —la portada, las dos fichas de diplomado,
   los dieciséis módulos— eran justamente las que NO tenían por dónde
   preguntar. Quien llegaba de Google a un módulo y quería saber el precio no
   tenía a quién escribir.

   Aquí es un enlace, no un botón: sin JavaScript no hay diálogo que abrir, así
   que lleva al formulario de nosotros.html, que es el mismo sitio donde acaba
   el diálogo de las otras. Con `#contacto` para aterrizar en el formulario y
   no en lo alto de la página.

   Reutiliza las clases del flotante de app.js para que sea el mismo botón en
   los dos sitios: si un día cambia el estilo, cambia en ambos. */
const botonContacto = () => `
<div class="contacto-flotante">
  <a class="btn contacto-btn" href="${SITIO}/plataforma/nosotros.html#contacto">
    <span class="material-symbols-outlined" aria-hidden="true">forum</span>
    <span class="contacto-txt">¿Tienes dudas?</span></a>
</div>`;

const pie = () => `${botonContacto()}
<footer class="franja tenue" style="margin-top:var(--e4)">
  <div class="dentro" style="display:flex;flex-wrap:wrap;gap:var(--e3);justify-content:space-between">
    <div>
      <b>${ESCUELA.nombre}</b>
      <p class="tiny muted" style="max-width:46ch">${esc(ESCUELA.descripcion)}</p>
    </div>
    <nav class="tiny" style="display:flex;flex-direction:column;gap:6px">
      <a href="${SITIO}/programas/">Todos los programas</a>
      <a href="${SITIO}/plataforma/nosotros.html">Quiénes somos</a>
      <a href="${SITIO}/plataforma/servicios.html">Más servicios</a>
      <a href="${SITIO}/plataforma/verificar.html">Verificar un certificado</a>
      <a href="${SITIO}/plataforma/becas.html">Becas: ayuda a alguien a estudiar</a>
      <a href="${SITIO}/preguntas-frecuentes.html">Preguntas frecuentes</a>
      <a href="${SITIO}/plataforma/index.html?registro=1">Crear mi cuenta</a>
    </nav>
  </div>
</footer>`;

/**
 * Envuelve el contenido con todo lo que una página necesita para existir en un
 * buscador y al compartirla: título propio, descripción propia, canonical,
 * Open Graph, tarjeta de Twitter y los datos estructurados.
 */
/* Lo mínimo para que la página se vea mientras baja el resto.
   ═══════════════════════════════════════════════════════════════════════════
   `styles.css` pesa 216 KB y hasta que llega el navegador no pinta nada: eso
   es la pantalla en blanco que mide Google como «Largest Contentful Paint», y
   es factor de posicionamiento desde 2021. Aquí va sólo lo que ocupa el primer
   pantallazo —los colores, la tipografía, el ancho de la columna, la
   cabecera—, en línea, para que el texto esté en pantalla antes de que el CSS
   grande termine de bajar. Cuando llega, manda él: esto no lleva !important ni
   pelea con nada, sólo llega antes. */
/* Aquí NO hay modo oscuro, y quitarlo fue arreglar una pantalla rota.
   ═══════════════════════════════════════════════════════════════════════════
   Lo había, y hacía esto: estas páginas llevan todas `data-publico="si"`, y en
   styles.css el escaparate fija el fondo en blanco sin condiciones —los colores
   vivos de la portada sólo se leen como color sobre blanco—. Con el bloque
   oscuro puesto, quien tuviera el sistema en modo noche recibía la tinta clara
   (#e9ecef) escrita sobre ese blanco: titulares invisibles y cajas oscuras
   flotando en una página clara. Era la portada del dominio, la primera pantalla
   que ve quien llega de Google.

   Ninguna de estas páginas carga app.js, así que temas.js —que es quien pone
   `data-theme="light"` en lo público— no llega nunca aquí. El escaparate es de
   un solo tema a propósito; esto lo dice también en el CSS que va en línea, que
   es el que manda durante el primer pantallazo.

   `color-scheme:light` para que las barras de desplazamiento y los controles
   del navegador, que no leen tokens, tampoco se pinten de noche. */
/* La misma marca de versión del icono que usa herramientas/iconos.mjs, y por
   la misma razón: el navegador guarda los iconos en una caché aparte cuya
   única llave es la dirección, y sin cambiarla seguía saliendo la «E» vieja en
   la pestaña aunque el servidor ya diera el birrete. Se sube a mano y sólo
   cuando el dibujo cambie; las dos herramientas tienen que decir lo mismo. */
const VERSION_ICONO = '2026-09-03';

const CSS_CRITICO = `
:root{color-scheme:light;
  --fondo:#f4f6f8;--papel:#fff;--tinta:#1f2937;--tinta-2:#6b7280;
  --filete:#dde3ea;--primary:#132743;--on-primary:#fff;--secondary:#1b7f76;}
body{margin:0;background:var(--fondo);color:var(--tinta);
  font-family:'Hanken Grotesk',-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
  line-height:1.6;}
.pub-header{background:var(--papel);border-bottom:1px solid var(--filete);}
.pub-inner{max-width:1080px;margin:0 auto;padding:12px 20px;display:flex;
  flex-wrap:wrap;align-items:center;gap:16px;}
.pub-brand{font-weight:700;color:var(--tinta);text-decoration:none;}
.pub-main{max-width:1080px;margin:0 auto;padding:24px 20px 64px;}
h1{font-size:clamp(26px,5vw,40px);line-height:1.15;margin:0 0 12px;}
h2{font-size:22px;margin:32px 0 10px;}
h3{font-size:17px;margin:0 0 6px;}
a{color:var(--secondary);}
.entrada{font-size:18px;color:var(--tinta-2);max-width:62ch;}
.caja{background:var(--papel);border:1px solid var(--filete);border-radius:10px;}
.migas{font-size:13px;color:var(--tinta-2);margin:0 0 14px;}
.migas a{color:var(--tinta-2);}
.tiny{font-size:13px;}
.muted{color:var(--tinta-2);}`.replace(/\n\s*/g, '');

/* El rastro de migas, que sirve para dos cosas a la vez: una persona sabe
   dónde está, y Google enseña «escuelacem.com › Programas › Marketing Digital»
   en vez de la dirección cruda. Lo segundo necesita además el BreadcrumbList
   de los datos estructurados, que se arma con esta misma lista. */
const migas = (pasos) => `
  <nav class="migas" aria-label="Dónde estás">
    ${pasos.map((p, i) => (i === pasos.length - 1
      ? `<span aria-current="page">${esc(p.nombre)}</span>`
      : `<a href="${esc(p.url)}">${esc(p.nombre)}</a> ›`)).join(' ')}
  </nav>`;

const migasJsonLd = (pasos) => ({
  '@type': 'BreadcrumbList',
  itemListElement: pasos.map((p, i) => ({
    '@type': 'ListItem', position: i + 1, name: plano(p.nombre),
    ...(p.url ? { item: p.url } : {}),
  })),
});

/* Las páginas públicas salen en una de sus dos versiones, con el mismo
   marcado: 'oscura' o 'clara'. Primero fue sólo la portada; desde el 22 de
   octubre de 2026 son las veintidós que escribe este archivo, para que no
   haya un salto de diseño al pasar de la portada a un programa. Los colores de cada una están en styles.css (body.ini-oscura y
   body.ini-clara); aquí sólo los de la primera pintada, para que la página
   no salga un instante con los de la otra mientras llega la hoja grande. */
const TEMA_PORTADA = 'clara';   // la que ve quien llega por primera vez (decisión del dueño, 22-oct)

/* El botón que cambia de versión. Dos: uno en la fila de botones del
   escritorio y otro junto a la hamburguesa del teléfono, donde la fila de
   botones vive dentro del menú plegado y nadie lo encontraría. Los iconos son
   SVG y no la tipografía de iconos: en la cabecera, si esa fuente tarda, se
   leería la palabra «light_mode». Se ve el sol en la oscura y la luna en la
   clara: el botón enseña adónde lleva, no dónde se está. */
const botonTema = (clase) => `<button type="button" class="ini-tema ${clase}" aria-label="Cambiar de versión">
      <svg class="sol" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>
      <svg class="luna" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6z"/></svg></button>`;
const PRIMERA_PINTADA = {
  oscura: '--fondo:#050a14;--papel:#0b1426;--hueco:#101c33;--tinta:#eaf1fb;--tinta-2:#a3b3cb;'
    + '--filete:rgba(148,190,255,.14);--primary:#9fc1ff;--on-primary:#06101f;--secondary:#3ee6d2;'
    + 'background:#050a14;color:#eaf1fb;',
  clara: '--fondo:#f4f7fc;--papel:#ffffff;--hueco:#edf2fa;--tinta:#0b1630;--tinta-2:#46546e;'
    + '--filete:rgba(13,36,64,.1);--primary:#0d2440;--on-primary:#fff;--secondary:#087a6f;'
    + 'background:#f4f7fc;color:#0b1630;',
};

/* Los servidores de fuera, avisados de golpe y no en fila.
   Sin esto el navegador descubre cada uno cuando le toca y paga el DNS y el
   saludo TLS de cada cual por separado, con la pantalla en blanco mientras
   tanto. El de fonts.gstatic.com estaba DESPUÉS de la hoja que lo dispara,
   o sea llegando tarde a su propia fiesta.
   
   Esto vive aquí y no en el HTML generado, y esa distinción costó una
   regresión: herramientas/acelerar-cabeceras.mjs arregló las 75 pantallas
   escritas a mano Y las de /programas/, pero éstas se regeneran solas cada
   noche desde esta plantilla — así que a la mañana siguiente volvían atrás.
   Lo que se genera se arregla en el generador. */
function pagina({ titulo, descripcion, url, cuerpo, jsonLd, imagen, activa, profundidad }) {
  const arriba = '../'.repeat(profundidad);
  return `<!doctype html>
<html lang="es" data-publico="si">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(descripcion)}">
<link rel="canonical" href="${esc(url)}">
${/* El .ico va con dirección absoluta y el primero. Google lo busca en la raíz
      del dominio ANTES de leer esta línea, y mientras no estuvo enseñaba en el
      resultado de búsqueda un cuadrito negro con la inicial del dominio.
      Ver herramientas/iconos.mjs. */''}
<link rel="icon" href="/favicon.ico?v=${VERSION_ICONO}" sizes="32x32">
<link rel="icon" type="image/png" sizes="96x96" href="${arriba}plataforma/assets/favicon-96.png?v=${VERSION_ICONO}">
<link rel="icon" type="image/svg+xml" href="${arriba}plataforma/assets/favicon.svg?v=${VERSION_ICONO}">
<link rel="apple-touch-icon" href="${arriba}plataforma/assets/icono-180.png?v=${VERSION_ICONO}">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="${TEMA_PORTADA === 'clara' ? '#f4f7fc' : '#050a14'}">

<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(ESCUELA.nombre)}">
${/* es_VE y no es_ES. El sitio declaraba español DE ESPAÑA en las 25
      páginas, y esto es una escuela de Caracas: le estaba diciendo a
      Facebook, a WhatsApp y a LinkedIn que su público está a ocho mil
      kilómetros de donde está. */''}
<meta property="og:locale" content="es_VE">
<meta property="og:title" content="${esc(titulo)}">
<meta property="og:description" content="${esc(descripcion)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(imagen || TARJETA)}">
<meta property="og:image:alt" content="${esc(titulo)}">
${/* Las medidas van declaradas. Sin ellas, WhatsApp y X no saben si la imagen
      es grande o pequeña hasta bajarla, y por si acaso pintan la tarjeta
      chica —la de una línea— en vez de la grande con foto. */''}
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(titulo)}">
<meta name="twitter:description" content="${esc(descripcion)}">
<meta name="twitter:image" content="${esc(imagen || TARJETA)}">
<meta name="twitter:image:alt" content="${esc(titulo)}">
${/* En qué idioma y para quién. El sitio está sólo en castellano, así que el
      hreflang se apunta a sí mismo y declara «x-default»: sin eso, un buscador
      que ve una página en español y a alguien buscando en español desde México
      no tiene forma de saber que ésta es LA versión, no una de varias. */''}
<link rel="alternate" hreflang="es" href="${esc(url)}">
<link rel="alternate" hreflang="es-VE" href="${esc(url)}">
<link rel="alternate" hreflang="x-default" href="${esc(url)}">
${/* Y en qué región se enseña, que es distinto del idioma: hay mucha gente
      buscando en castellano a la que esta escuela no le sirve porque está en
      otro continente, y mucha en Caracas a la que sí. */''}
${/* «VE-M» es Miranda en ISO 3166-2, que es lo que dice la dirección de la
      casa. Estaba puesto «VE-A», que es Distrito Capital: suposición mía de
      cuando no sabía el estado, y contradecía al `addressRegion`. */''}
<meta name="geo.region" content="VE-M">
<meta name="geo.placename" content="Caracas ${ESCUELA.codigoPostal}, ${ESCUELA.paisNombre}">
<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">

<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<style>${CSS_CRITICO}</style>
${/* Los colores de cada versión desde la primera pintada: styles.css tarda en
     llegar, y mientras tanto la cabecera se pintaba con los de siempre y luego
     saltaba. Sora es la letra de los titulares y JetBrains Mono la de los
     rótulos. */''}
<style>body.ini-oscura{${PRIMERA_PINTADA.oscura}}body.ini-clara{${PRIMERA_PINTADA.clara}}::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal;}</style>
<link href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">
<link href="https://fonts.googleapis.com/css2?family=Sora:wght@500;600&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet">
<link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=block" rel="stylesheet">
<link rel="stylesheet" href="${arriba}plataforma/assets/styles.css?v=${VERSION_ASSETS}">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body class="cem-publico ini-portada ini-${TEMA_PORTADA}">
<script>try{var t=localStorage.getItem('cemPortadaTema');if(t==='clara'||t==='oscura'){document.body.classList.remove('ini-oscura','ini-clara');document.body.classList.add('ini-'+t);}}catch(e){}</script>
${cabecera(activa)}
${cuerpo}
${pie()}
${menuDelTelefono}
${temaYRaton}
${sesionEnCabecera}
${contarLaVisita(url)}
${medirYAtender(arriba, clavePromo(url))}
</body>
</html>
`;
}

/* Los píxeles, el WhatsApp y Cemi en las páginas generadas.
   ═══════════════════════════════════════════════════════════════════════════
   Son las páginas donde cae la gente desde Google y desde los anuncios, y
   hasta septiembre de 2026 eran las únicas SIN nada de esto: sin píxel no se
   podía medir una campaña, sin WhatsApp no había por dónde escribir, y Cemi
   —que existe para las dudas de compra— estaba en las 62 pantallas privadas
   y en ninguna de éstas.

   Los identificadores y el número no van escritos aquí: los lee `medir.js`
   de Configuración en cada visita, así que pegarlos ahí basta y no hay que
   esperar a que la tarea de la noche regenere nada.

   Cemi se carga cuando el navegador está ocioso (o a los dos segundos y
   medio), no con la página: trae el cliente de la base y aquí cada kilobyte
   antes de pintar cuenta. Si algo falla, no pasa nada: la página ya está. */
const medirYAtender = (arriba, promo) => `
<script type="module">
${/* Un import necesita «./» delante en la raíz: «plataforma/…» a secas lo
     toma el navegador por el nombre de un paquete y no lo resuelve. */''}
import { arrancarMedicion } from '${arriba || './'}plataforma/assets/medir.js?v=${VERSION_ASSETS}';
arrancarMedicion({ whatsapp: true });
${promo ? `import('${arriba || './'}plataforma/assets/promo.js?v=${VERSION_ASSETS}')
  .then((m) => m.montarPromocion({ pantalla: ${JSON.stringify(promo)} })).catch(() => {});` : ''}
const cemi = () => import('${arriba || './'}plataforma/assets/asistente.js?v=${VERSION_ASSETS}')
  .then((m) => m.montarAsistente({ ambito: 'visitante' })).catch(() => {});
('requestIdleCallback' in window) ? requestIdleCallback(cemi, { timeout: 4000 }) : setTimeout(cemi, 2500);
</script>`;

/* Qué promoción le toca a cada página.
   ═══════════════════════════════════════════════════════════════════════════
   Hasta el 24 de septiembre de 2026 estas páginas —la portada de
   escuelacem.com, /programas/, Contacto, Preguntas y cada programa— no
   montaban ninguna promoción: sólo las cuatro del portal que llaman a
   `mount({pub:true})`. O sea que la oferta estaba en todas partes menos donde
   llega la gente desde Google y desde los anuncios.

   La clave es el TIPO de página, la misma que se marca en Campañas → «Dónde
   sale»: la portada de aquí y la del portal son las dos «inicio». La franja
   la carga promo.js en cuanto hay configuración, no cuando el navegador está
   ocioso como Cemi: va arriba del todo y cuanto antes salga, menos empuja lo
   que ya se está leyendo. La 404 no lleva ninguna. */
function clavePromo(url) {
  const ruta = new URL(url).pathname.replace(/\.html$/, '').replace(/^\/|\/$/g, '');
  if (ruta === '' || ruta === 'index') return 'inicio';
  if (ruta === 'programas' || ruta === 'programas/index') return 'catalogo';
  if (ruta.startsWith('programas/')) return 'curso';
  if (ruta === 'contacto' || ruta === 'preguntas-frecuentes') return ruta;
  return null;
}

/* Contar la visita, sin traerse `app.js` por delante.
   ═══════════════════════════════════════════════════════════════════════════
   `cem_visitas` llevaba meses vacía, y no era porque faltara nada en la base:
   la función `cem_visita_anotar` existe, su índice único existe, y las
   pantallas de la plataforma que llaman a `mount({pub:true})` la llaman bien.
   Vacía estaba porque LAS PÁGINAS QUE RECIBEN LA VISITA no la llamaban: éstas,
   las veinticuatro que genera este archivo, que son justamente a las que manda
   Google y para las que se hizo todo el trabajo de SEO. No cargan `app.js`, y
   por tanto no cargaban nada.

   Va suelto y a mano en lugar de importar `app.js` a propósito: esa es la
   diferencia entre 4 KB y 190 KB de JavaScript en una página cuya única virtud
   es abrir rápido. Aquí sólo hace falta una llamada.

   Y va con `keepalive`, que es lo que permite que la petición sobreviva a que
   la persona se vaya de la página en el mismo segundo. Sin eso se pierde justo
   la visita más corta, que es la mayoría. Si falla, no pasa nada: contar
   visitas no puede romperle la página a nadie. */
/* Una vez por pestaña y pantalla: recargar diez veces no son diez visitas. */
const contarLaVisita = (url) => `
<script>
(function () {
  try {
    var pantalla = ${JSON.stringify(new URL(url).pathname.replace(/\.html$/, '').replace(/^\/|\/$/g, '') || 'inicio')};
    if (sessionStorage.getItem('cemVisto:' + pantalla)) return;
    sessionStorage.setItem('cemVisto:' + pantalla, '1');
    var p = new URLSearchParams(location.search);
    var canal = p.get('utm_source') || p.get('origen') || p.get('ref') || '';
    if (!canal && document.referrer) {
      var h = new URL(document.referrer).hostname;
      if (h && h !== location.hostname) canal = h.replace(/^www\\./, '');
    }
    fetch('${BASE}/rest/v1/rpc/cem_visita_anotar', {
      method: 'POST', keepalive: true,
      headers: { 'apikey': '${CLAVE}', 'Authorization': 'Bearer ${CLAVE}',
                 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_pantalla: pantalla, p_canal: canal || null,
                             p_campana: p.get('utm_campaign') || null }),
    }).catch(function () {});
  } catch (e) { /* almacenamiento bloqueado o navegación privada: da igual */ }
})();
</script>`;

/* El menú del teléfono, en las páginas que no cargan app.js.
   ═══════════════════════════════════════════════════════════════════════════
   En un móvil esta cabecera era estática: la marca, los cinco enlaces en dos
   renglones y los dos botones, todo desplegado y pegado arriba mientras se
   lee. Cerca de ciento veinte píxeles de los ochocientos que hay en un
   teléfono de 390, ocupados de forma permanente por un menú que se usa una vez.

   La cabecera que monta `app.js` ya se pliega en un botón desde hace tiempo, y
   toda la mecánica —las clases `.abierto`, el ancho del botón, cómo cae el
   menú desplegado— está escrita en `styles.css` y compartida. Lo único que
   faltaba aquí era quien la encendiera, porque estas páginas no cargan app.js:
   son estáticas a propósito, tienen que pintar sin esperar 190 KB.

   Así que va suelto, por lo mismo que el contador de visitas de aquí arriba:
   veinte líneas dentro del HTML no cuestan una petición ni un byte de espera,
   y traerse `app.js` entero para un botón sería pagar la casa por una llave.

   Encender el menú es además lo que APAGA el reparto en dos renglones: la
   regla de `styles.css` que lo parte pide `.estatica:not(.con-menu)`. Sin
   JavaScript no hay clase, y el menú se queda como estaba — desplegado, feo y
   funcionando. Lo que no puede fallar es lo que no depende de nada.

   Se cierra al elegir un enlace, con Escape y tocando fuera, que son las tres
   formas en que la gente sale de un menú sin pensarlo. */
/* El botón de versión (sol y luna) y las manchas de color que se apartan del
   ratón, en todas las páginas generadas. La versión elegida se guarda en
   `cemPortadaTema` y la recoge el guion corto que va justo después de <body>
   en cada página, así que se conserva al pasar de una a otra. El círculo que
   se abre desde el botón es una transición de vista: donde el navegador no la
   tiene, o con «reducir movimiento», el cambio es directo. */
const temaYRaton = `<script>
(function () {
  var b = document.body;
  var botones = document.querySelectorAll('.ini-tema');
  var quieto = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var poner = function () {
    var clara = b.classList.contains('ini-clara');
    botones.forEach(function (x) {
      x.setAttribute('aria-label', clara ? 'Cambiar a la versión oscura' : 'Cambiar a la versión clara');
      x.title = clara ? 'Versión oscura' : 'Versión clara';
    });
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = clara ? '#f4f7fc' : '#050a14';
  };
  var cambiar = function () {
    var clara = !b.classList.contains('ini-clara');
    b.classList.toggle('ini-clara', clara);
    b.classList.toggle('ini-oscura', !clara);
    try { localStorage.setItem('cemPortadaTema', clara ? 'clara' : 'oscura'); } catch (e) {}
    poner();
    if (window.cemMedir) window.cemMedir('tema', { tema: clara ? 'clara' : 'oscura' });
  };
  botones.forEach(function (x) {
    x.addEventListener('click', function () {
      if (!document.startViewTransition || quieto) { cambiar(); return; }
      var r = x.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var radio = Math.hypot(Math.max(cx, innerWidth - cx), Math.max(cy, innerHeight - cy));
      document.startViewTransition(cambiar).ready.then(function () {
        document.documentElement.animate(
          { clipPath: ['circle(0px at ' + cx + 'px ' + cy + 'px)', 'circle(' + radio + 'px at ' + cx + 'px ' + cy + 'px)'] },
          { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' });
      }).catch(function () {});
    });
  });
  poner();
  if (quieto || !(window.matchMedia && matchMedia('(pointer: fine)').matches)) return;
  var x = 0, y = 0, pedido = false;
  window.addEventListener('pointermove', function (e) {
    x = -((e.clientX / innerWidth) * 2 - 1);
    y = -((e.clientY / innerHeight) * 2 - 1);
    if (pedido) return;
    pedido = true;
    requestAnimationFrame(function () {
      pedido = false;
      document.documentElement.style.setProperty('--raton-x', x.toFixed(3));
      document.documentElement.style.setProperty('--raton-y', y.toFixed(3));
    });
  });
})();
</script>
`;

/* «Mi panel» si ya entraste. Estas páginas no cargan el cliente de la base,
   así que se mira si el navegador guarda una sesión (la clave por omisión de
   supabase-js, que nucleo.js no cambia). Si la hay, los dos botones se
   cambian por uno que lleva a plataforma/index.html, y ésa ya manda a cada
   rol a su panel. Sin sesión no se toca nada. */
const sesionEnCabecera = `<script>
(function () {
  try {
    var s = JSON.parse(localStorage.getItem('sb-${new URL(BASE).hostname.split('.')[0]}-auth-token') || 'null');
    if (!s || !s.refresh_token) return;
  } catch (e) { return; }
  document.querySelectorAll('.pub-cta').forEach(function (c) {
    c.querySelectorAll('a.btn').forEach(function (a) { a.remove(); });
    var a = document.createElement('a');
    a.className = 'btn outline sm';
    a.href = '${SITIO}/plataforma/index.html';
    a.textContent = 'Mi panel';
    c.appendChild(a);
  });
})();
</script>`;

const menuDelTelefono = `
<script>
(function () {
  var h = document.querySelector('.pub-header.estatica');
  var b = h && h.querySelector('#pubMenu');
  if (!b) return;
  b.hidden = false;
  h.classList.add('con-menu');
  function abrir(si) {
    h.classList.toggle('abierto', si);
    b.setAttribute('aria-expanded', si ? 'true' : 'false');
    b.setAttribute('aria-label', si ? 'Cerrar el menú' : 'Abrir el menú');
  }
  b.addEventListener('click', function () {
    abrir(!h.classList.contains('abierto'));
  });
  Array.prototype.forEach.call(h.querySelectorAll('nav a, .pub-cta a'), function (a) {
    a.addEventListener('click', function () { abrir(false); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && h.classList.contains('abierto')) { abrir(false); b.focus(); }
  });
  document.addEventListener('click', function (e) {
    if (h.classList.contains('abierto') && !h.contains(e.target)) abrir(false);
  });
})();
</script>`;

// ── una página por programa ───────────────────────────────────────────────

function paginaDelPrograma(c, modulos, lecciones, cohortes) {
  const url = `${SITIO}/programas/${c.apodo}.html`;
  const tipo = TIPO[c.tipo] || 'Programa';
  const modalidad = MODALIDAD[c.modalidad] || '';
  const nivel = NIVEL[c.nivel] || '';

  /* El título es lo que se lee en el resultado de Google, y ahí caben unos 60
     caracteres antes de que lo corte con puntos suspensivos.
     ─────────────────────────────────────────────────────────────────────────
     Va primero el nombre del programa —que es lo que la persona escribió en el
     buscador— y las coletillas después, en orden de menos a más prescindible.
     Si el nombre ya es largo, se sueltan por la cola en vez de dejar que Google
     corte por donde le toque: perder «CEM» al final es barato, perder la mitad
     del nombre del programa no. */
  const nombre = plano(c.nombre);
  const donde = c.modalidad === 'presencial' ? 'presencial' : 'online';
  const titulo = [
    `${nombre} · ${tipo} ${donde} | ${ESCUELA.nombre}`,
    `${nombre} · ${tipo} ${donde} | CEM`,
    `${nombre} | ${ESCUELA.nombre}`,
    `${nombre} | CEM`,
    nombre,
  ].find((t) => t.length <= 60) || nombre;

  const descripcion = recortar(
    c.descripcion_corta || c.subtitulo || c.descripcion
    || `${tipo} de ${ESCUELA.nombre}${c.horas ? ` de ${c.horas} horas` : ''}`
       + `${modalidad ? `, ${modalidad.toLowerCase()}` : ''}, con certificado verificable.`);

  const mios = modulos.filter((m) => m.course_id === c.id)
    .sort((a, b) => (a.orden || 0) - (b.orden || 0));
  const proxima = cohortes
    .filter((h) => h.course_id === c.id && h.fecha_inicio)
    .sort((a, b) => String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)))[0];

  /* Los datos estructurados. Es lo que convierte un resultado normal en uno
     con el precio, la duración y la modalidad a la vista. Google exige que un
     Course lleve al menos una instancia con su modalidad y su carga de
     trabajo; sin eso lo ignora en silencio, que es la forma más fácil de
     creer que se hizo y no haber hecho nada. */
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Course',
        '@id': `${url}#curso`,
        name: plano(c.nombre),
        description: plano(c.descripcion || c.descripcion_corta || descripcion),
        url,
        inLanguage: 'es',
        ...(c.imagen_url ? { image: c.imagen_url } : {}),
        ...(c.categoria ? { about: plano(c.categoria) } : {}),
        ...(nivel ? { educationalLevel: nivel } : {}),
        ...(c.certificado_nombre
          ? { educationalCredentialAwarded: plano(c.certificado_nombre) } : {}),
        ...(mios.length ? { syllabusSections: mios.map((m, i) => ({
          '@type': 'Syllabus',
          name: plano(m.titulo),
          position: i + 1,
          ...(m.descripcion ? { description: plano(m.descripcion) } : {}),
        })) } : {}),
        provider: { '@type': 'EducationalOrganization', name: ESCUELA.nombre, url: SITIO },
        offers: [{
          '@type': 'Offer',
          category: Number(c.precio) > 0 ? 'Paid' : 'Free',
          price: Number(c.precio) || 0,
          priceCurrency: c.moneda || 'EUR',
          availability: 'https://schema.org/InStock',
          url,
        }],
        hasCourseInstance: [{
          '@type': 'CourseInstance',
          courseMode: MODALIDAD_SCHEMA[c.modalidad] || 'Online',
          ...(c.horas ? { courseWorkload: `PT${Number(c.horas)}H` } : {}),
          ...(proxima ? { startDate: proxima.fecha_inicio } : {}),
          inLanguage: 'es',
          courseSchedule: {
            '@type': 'Schedule',
            repeatFrequency: 'Weekly',
            repeatCount: Math.max(1, mios.length || 4),
          },
        }],
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${SITIO}/` },
          { '@type': 'ListItem', position: 2, name: 'Programas', item: `${SITIO}/programas/` },
          { '@type': 'ListItem', position: 3, name: plano(c.nombre), item: url },
        ],
      },
    ],
  };

  const ficha = [
    ['schedule', 'Duración', c.duracion_texto
      || (c.horas ? `${c.horas} ${Number(c.horas) === 1 ? 'hora' : 'horas'}` : null)],
    ['devices', 'Modalidad', modalidad],
    ['stairs', 'Nivel', nivel],
    ['category', 'Área', c.categoria],
    ['workspace_premium', 'Certificado', c.certificado_nombre || 'Certificado verificable'],
    ['event', 'Próximo inicio', proxima?.fecha_inicio
      ? new Date(proxima.fecha_inicio + 'T00:00:00').toLocaleDateString('es-ES',
          { day: 'numeric', month: 'long', year: 'numeric' })
      : 'Inscripción abierta'],
  ].filter(([, , v]) => v);

  const cuerpo = `
<main class="pub-main" style="max-width:1080px">
  <nav class="tiny muted" aria-label="Dónde estás" style="margin-bottom:var(--e2)">
    <a href="${SITIO}/">Inicio</a> ›
    <a href="${SITIO}/programas/">Programas</a> ›
    <span>${esc(plano(c.nombre))}</span>
  </nav>

  <article>
    <p class="ojal">${esc(tipo)}${c.categoria ? ` · ${esc(plano(c.categoria))}` : ''}</p>
    <h1>${esc(plano(c.nombre))}</h1>
    ${c.subtitulo ? `<p class="entrada">${esc(plano(c.subtitulo))}</p>` : ''}

    <div class="row sep" style="gap:12px;align-items:center;flex-wrap:wrap">
      <span class="cuota-monto">${esc(dinero(c.precio, c.moneda))}</span>
      ${/* A `comprar.html`, no a la inscripción de siempre. Estas páginas son
            justo las que encuentra alguien que llega de Google y no nos
            conoce: mandarlo a una pantalla que exige sesión es pedirle que se
            registre antes de dejarle comprar. `comprar.html` pide nombre y
            correo y va a la pasarela; si resulta que ya tenía sesión abierta,
            ella misma lo devuelve al camino de siempre. */''}
      <a class="btn gold" href="${SITIO}/plataforma/comprar.html?curso=${esc(c.id)}">
        Inscribirme <span class="material-symbols-outlined">arrow_forward</span></a>
      <a class="btn outline" href="${SITIO}/plataforma/curso.html?id=${esc(c.id)}">Ver la ficha completa</a>
    </div>

    <dl class="grid" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));
        gap:var(--e2);margin:var(--e3) 0">
      ${ficha.map(([ico, k, v]) => `<div class="caja" style="padding:14px">
        <dt class="tiny muted" style="display:flex;align-items:center;gap:6px">
          <span class="material-symbols-outlined" style="font-size:17px">${ico}</span>${esc(k)}</dt>
        <dd style="margin:4px 0 0;font-weight:600">${esc(plano(v))}</dd></div>`).join('')}
    </dl>

    ${c.descripcion ? `<section>
      <h2>De qué va</h2>
      ${plano(c.descripcion).split(/\n{2,}|(?<=\.)\s{2,}/).filter(Boolean)
        .map((p) => `<p>${esc(p)}</p>`).join('')}
    </section>` : ''}

    ${mios.length ? `<section>
      <h2>Temario</h2>
      <ol class="hilo">
        ${mios.map((m) => {
          const suyas = lecciones.filter((l) => l.module_id === m.id)
            .sort((a, b) => (a.orden || 0) - (b.orden || 0));
          return `<li>
            <h3>${esc(plano(m.titulo))}</h3>
            ${m.descripcion ? `<p class="tiny muted">${esc(plano(m.descripcion))}</p>` : ''}
            ${suyas.length ? `<ul class="tiny muted">${suyas
              .map((l) => `<li>${esc(plano(l.titulo))}</li>`).join('')}</ul>` : ''}
          </li>`;
        }).join('')}
      </ol>
    </section>` : ''}

    <section class="caja" style="padding:var(--e3);margin-top:var(--e3)">
      <h2 style="margin-top:0">¿Te apuntas?</h2>
      <p>Puedes pagar de una vez con un 10 % de descuento, o repartirlo en 3 o 6 cuotas.
        Al terminar recibes tu ${esc(plano(c.certificado_nombre || 'certificado'))}, con un
        código que cualquiera puede comprobar en nuestra web.</p>
      <a class="btn gold" href="${SITIO}/plataforma/comprar.html?curso=${esc(c.id)}">
        Inscribirme en ${esc(plano(c.nombre))}</a>
    </section>
  </article>
</main>`;

  return pagina({
    titulo, descripcion, url, cuerpo, jsonLd,
    imagen: c.imagen_url || null, activa: 'programas', profundidad: 1,
  });
}

// ── el catálogo estático ──────────────────────────────────────────────────

function paginaDelCatalogo(cursos, temario) {
  const url = `${SITIO}/programas/`;
  const nModulos = temario.diplomados.reduce((a, d) => a + d.modulos.length, 0);
  /* El título era palabra por palabra el mismo que el de la portada. Dos
     páginas con el mismo <title> compiten entre ellas por la misma búsqueda y
     Google acaba escogiendo una —normalmente la que no quieres—. */
  const titulo = `Diplomados y cursos en Caracas · ${nModulos} certificaciones | CEM`;
  const descripcion = recortar(
    `Los ${temario.diplomados.length} diplomados del CEM en Caracas y sus ${nModulos} módulos, `
    + `cada uno con certificado propio y verificable: marketing digital, inteligencia `
    + `artificial, video, Photoshop, Illustrator y branding.`);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      /* Antes había aquí una copia a mano de la escuela, y ya había divergido de
         la de verdad: sin `areaServed`, sin `inLanguage`, sin región — y sin el
         logotipo cuando se añadió. Dos nodos con el MISMO `@id` diciendo cosas
         distintas es de lo peor que se le puede dar a Google, porque resuelve el
         `@id` de forma global y acaba sin saber a cuál creer. Una sola fuente. */
      escuelaJsonLd(),
      {
        '@type': 'ItemList',
        name: 'Programas del CEM',
        numberOfItems: cursos.length,
        itemListElement: cursos.map((c, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: plano(c.nombre),
          url: `${SITIO}/programas/${c.apodo}.html`,
        })),
      },
    ],
  };

  /* Agrupados por área. Un listado de veinte cosas seguidas no lo lee nadie, y
     los encabezados de cada grupo son además las palabras por las que se
     busca: «marketing digital», «inteligencia artificial». */
  const areas = [...new Set(cursos.map((c) => plano(c.categoria) || 'Otros programas'))].sort();

  const pasos = [{ nombre: 'Inicio', url: `${SITIO}/` }, { nombre: 'Programas' }];
  jsonLd['@graph'].push(migasJsonLd(pasos));
  jsonLd['@graph'].push({
    '@type': 'ItemList',
    name: 'Diplomados y módulos del CEM',
    numberOfItems: temario.diplomados.length + nModulos,
    itemListElement: [
      ...temario.diplomados.map((d, i) => ({
        '@type': 'ListItem', position: i + 1, name: d.nombre,
        url: `${SITIO}/programas/${d.apodo}.html`,
      })),
      ...temario.diplomados.flatMap((d) => d.modulos).map((m, i) => ({
        '@type': 'ListItem', position: temario.diplomados.length + i + 1, name: m.nombre,
        url: `${SITIO}/programas/${m.apodo}.html`,
      })),
    ],
  });

  const cuerpo = `
<section class="portada-cem centrada">
  <div class="dentro">
    ${migas(pasos)}
    <span class="ojal">${temario.diplomados.length} diplomados · ${nModulos} certificaciones</span>
    <h1>Programas del CEM</h1>
    <p class="lema">Dos diplomados de ocho módulos cada uno. Cada módulo se certifica por
      separado, con su propio código de verificación.</p>
  </div>
</section>

${/* La portada de cada diplomado, y nada más. Los módulos, al entrar.
     ═══════════════════════════════════════════════════════════════════════
     Antes esta página listaba los DIECISÉIS módulos de los dos diplomados,
     con su tarjeta cada uno. Quien llegaba buscando «qué ofrece el CEM» se
     encontraba dieciséis cosas y ninguna manera de saber cuáles van juntas:
     la decisión que se toma aquí es entre dos diplomados, no entre dieciséis
     módulos, y la página la estaba enterrando bajo el detalle.

     Ahora se ve una portada por diplomado —qué es, para quién, cuánta gente
     lo ha cursado, cuántos módulos y certificados tiene— y se entra a ver el
     temario. Lo de dentro no desaparece: cada módulo conserva su página, su
     certificado y su sitio en el mapa del sitio, y la tira de colores de
     abajo los enseña todos de un vistazo sin ocupar media pantalla. */''}
${temario.diplomados.map((d, i) => `
<section class="franja${i % 2 === 0 ? ' tenue' : ''}">
  <div class="dentro">
    <article class="portada-programa" style="--mod-color:${d.modulos[0]?.color || 'var(--primary)'}">
      <div class="pp-tira" aria-hidden="true">
        ${d.modulos.map((m) => `<i style="background:${m.color}"></i>`).join('')}
      </div>
      <div class="pp-cuerpo">
        <span class="ojal">Diplomado · ${d.modulos.length} módulos</span>
        <h2><a href="${SITIO}/programas/${d.apodo}.html">${esc(d.nombre)}</a></h2>
        <p class="entrada">${esc(d.que)}</p>

        <ul class="pp-datos">
          <li><b>${d.modulos.length}</b><span>módulos</span></li>
          <li><b>${d.modulos.length}</b><span>certificados</span></li>
          <li><b>${d.personas}</b><span>lo han cursado</span></li>
          <li><b>${d.diplomas}</b><span>diplomas emitidos</span></li>
        </ul>

        <p class="avala"><span class="punto"></span>
          ${d.personas} personas en ${d.promociones}
          promoci${d.promociones === 1 ? 'ón' : 'ones'} · cada módulo se certifica por separado</p>

        <div class="portada-manos" style="margin-bottom:0">
          <a class="btn" href="${SITIO}/programas/${d.apodo}.html">
            Ver el diplomado de ${esc(d.corto)}</a>
        </div>
      </div>
    </article>
  </div>
</section>`).join('')}

${!cursos.length ? '' : `
<section class="franja">
  <div class="dentro">
    <h2>Convocatorias abiertas</h2>
    <p class="entrada">${cursos.length === 1 ? 'Un programa' : `${cursos.length} programas`}
      con inscripción abierta ahora mismo.</p>
    ${areas.map((area) => {
      const suyos = cursos.filter((c) => (plano(c.categoria) || 'Otros programas') === area);
      return `<h3>${esc(area)}</h3>
      <div class="rejilla-modulos">
        ${suyos.map((c) => `<a class="mod" style="--mod-color:var(--primary)"
          href="${SITIO}/programas/${esc(c.apodo)}.html">
          <div class="mod-cubierta"><span class="material-symbols-outlined"
            aria-hidden="true">school</span></div>
          <div class="mod-cuerpo"><h3>${esc(plano(c.nombre))}</h3>
            <p>${esc(recortar(c.descripcion_corta || c.subtitulo || '', 96))}</p>
            <p class="mod-pie">${esc(dinero(c.precio, c.moneda))}</p></div></a>`).join('')}
      </div>`;
    }).join('')}
  </div>
</section>`}

${bloqueCertificado(temario, `
    <p class="tiny muted" style="margin-top:var(--e3)">Si no tienes claro cuál de los dos te
      sirve, o quieres cursar un módulo suelto,
      <a href="${SITIO}/plataforma/nosotros.html">escríbenos</a>. Las
      <a href="${SITIO}/preguntas-frecuentes.html">preguntas frecuentes</a> contestan lo que más
      nos preguntan.</p>`)}`;

  return pagina({ titulo, descripcion, url, cuerpo, jsonLd, activa: 'programas', profundidad: 1 });
}

// ── el temario: dos diplomados y dieciséis módulos ────────────────────────
/* Todo lo de aquí abajo se escribe con lo que la base SABE —cuánta gente tiene
   cada certificado, en cuántas promociones se dio— y con las definiciones de
   herramientas/temario.mjs. Ni un precio, ni un horario, ni una fecha de la
   próxima convocatoria: eso no lo sé, y una página que lo invente es una
   página que miente en el primer resultado de Google. */

/** La escuela, en datos estructurados. Una sola vez, referenciada por @id. */
const escuelaJsonLd = () => ({
  '@type': 'EducationalOrganization',
  '@id': `${SITIO}#escuela`,
  name: ESCUELA.nombre,
  /* Los tres nombres por los que de verdad se busca esto. «Centro Educativo
     Multigeneracional» a secas es el que teclea quien no se acuerda de la sigla. */
  alternateName: [ESCUELA.nombreLargo, 'Centro Educativo Multigeneracional'],
  description: ESCUELA.descripcion,
  url: SITIO,
  foundingDate: ESCUELA.fundada,
  /* De qué sabe la casa. No es palabrería: es lo que se imparte de verdad,
     sacado de los dieciséis módulos que existen y tienen certificado emitido. */
  knowsAbout: [
    'Marketing digital', 'Community management', 'Gestión de anuncios',
    'Inteligencia artificial aplicada', 'Producción y edición de video',
    'Fotografía', 'Diseño gráfico', 'Branding',
  ],
  /* El logotipo, DICHO. Y es distinto del favicon, aunque salgan del mismo dibujo.
     ───────────────────────────────────────────────────────────────────────────
     Faltaba, y es la última pieza del problema del cuadrito con la «E». Google
     usa dos imágenes de marca por caminos separados:

       · el favicon (/favicon.ico y los <link rel="icon">) va al lado del
         resultado de búsqueda. Ése ya está.
       · `logo` de la organización va a la ficha de marca, y NO se deduce del
         favicon: si no se declara, Google no tiene logotipo del CEM y punto.

     Se declara el PNG de 512 y no el SVG a propósito: Google pide un mapa de
     bits (PNG, JPG o GIF) para `logo`, y descarta un SVG sin decir nada — el
     mismo silencio que ya costó encontrar lo del `viewBox`. El de 512 vale
     porque el birrete entra entero en su cuadrado, con su margen, sobre el navy
     de la casa; un logotipo recortado por los bordes Google lo rechaza.

     `image` es otra cosa: la tarjeta apaisada de 1200×630, la misma que sale al
     pegar un enlace en WhatsApp. Van las dos porque sirven a sitios distintos. */
  logo: {
    '@type': 'ImageObject',
    url: `${SITIO}/plataforma/assets/icono-512.png`,
    width: 512,
    height: 512,
    caption: `Logotipo de ${ESCUELA.nombre}`,
  },
  image: TARJETA,
  address: {
    '@type': 'PostalAddress',
    addressLocality: ESCUELA.ciudad,
    postalCode: ESCUELA.codigoPostal,
    addressRegion: ESCUELA.region,
    addressCountry: ESCUELA.pais,
  },
  areaServed: [
    { '@type': 'City', name: 'Caracas' },
    { '@type': 'Country', name: ESCUELA.paisNombre },
  ],
  inLanguage: 'es',
});

/** El sitio, en datos estructurados. Comparte `@id` con el que declaraba
 *  `plataforma/inicio.html`, así que tiene que ser LITERALMENTE el mismo nodo:
 *  de ahí que viva aquí y no escrito dos veces.
 *
 *  `WebSite` con `SearchAction` es lo que puede hacer que Google enseñe una caja
 *  de búsqueda propia debajo del resultado. Apunta al verificador, que es la
 *  única búsqueda real que tiene este sitio: quien busca en el CEM busca un
 *  certificado. (La copia de inicio.html apuntaba al catálogo; ya no.) */
const sitioJsonLd = () => ({
  '@type': 'WebSite',
  '@id': `${SITIO}#sitio`,
  url: SITIO,
  name: ESCUELA.nombre,
  inLanguage: 'es',
  publisher: { '@id': `${SITIO}#escuela` },
  potentialAction: {
    '@type': 'SearchAction',
    target: {
      '@type': 'EntryPoint',
      urlTemplate: `${SITIO}/plataforma/verificar.html?codigo={search_term_string}`,
    },
    'query-input': 'required name=search_term_string',
  },
});

/** Un módulo o un diplomado, como `Course` de schema.org. */
function cursoJsonLd({ nombre, que, url, esParteDe }) {
  return {
    '@type': 'Course',
    '@id': `${url}#curso`,
    name: nombre,
    description: recortar(que, 300),
    url,
    inLanguage: 'es',
    provider: { '@id': `${SITIO}#escuela` },
    /* `hasCourseInstance` es obligatorio para que Google lo tome como curso, y
       aquí sólo se declara lo que es cierto: se imparte en línea y en
       castellano. NO se pone precio ni fecha de inicio: no los sé, y un dato
       inventado en los datos estructurados es exactamente lo que hace que
       Google deje de fiarse del sitio entero. */
    hasCourseInstance: {
      '@type': 'CourseInstance',
      courseMode: 'Online',
      inLanguage: 'es',
      courseWorkload: 'PT0H',
    },
    ...(esParteDe ? { isPartOf: { '@type': 'Course', '@id': `${esParteDe}#curso` } } : {}),
  };
}

/** «48 personas ya tienen este certificado, de 4 promociones». */
function loQueAvala(m) {
  const p = m.personas === 1 ? '1 persona tiene' : `${m.personas} personas tienen`;
  const q = m.promociones === 1 ? 'una promoción' : `${m.promociones} promociones`;
  return `${p} este certificado, de ${q}.`;
}

/* ── las piezas visuales, compartidas por las cuatro páginas ───────────────
   Se escriben una vez y se usan en la portada, en el índice, en la página del
   diplomado y en la del módulo. Así el mismo módulo se ve igual en los cuatro
   sitios, que es lo que hace que un sitio parezca uno y no cuatro. */

/** La tarjeta de un módulo: su cubierta de color, su nombre y su definición.
 *
 *  La definición va ENTERA, sin recortar. Se cortaba a 96 caracteres y quince
 *  de los dieciséis módulos pasan de ahí, así que la ficha del diplomado —la
 *  página que tiene que vender— enseñaba quince frases partidas a la mitad:
 *  «Es la…», «responder a…». Y no había ningún «ver más» al lado, con lo que
 *  parecía un fallo más que una invitación a seguir leyendo.
 *
 *  La más larga mide 155 caracteres: dos renglones. Recortar ahorraba sesenta
 *  caracteres y costaba el sentido de la frase. La tarjeta entera sigue siendo
 *  un enlace al módulo, que es donde está el desarrollo largo.
 *
 *  (Esta explicación va aquí, en el código, y no dentro de la plantilla: un
 *  comentario HTML ahí dentro se imprime en las dieciséis tarjetas.) */
const tarjetaModulo = (m, dip, { conDiplomado = false } = {}) => `
  <a class="mod" style="--mod-color:${m.color}" href="${SITIO}/programas/${m.apodo}.html">
    <div class="mod-cubierta">
      <span class="mod-numero">Módulo ${m.orden}${conDiplomado ? ` · ${esc(dip.corto)}` : ''}</span>
      <span class="mod-cifra">${String(m.orden).padStart(2, '0')}</span>
      <span class="material-symbols-outlined" aria-hidden="true">${m.icono}</span>
    </div>
    <div class="mod-cuerpo">
      <h3>${esc(m.nombre)}</h3>
      <p>${esc(m.que)}</p>
    </div>
  </a>`;

/** Los ocho módulos como puntos de color. `aqui` marca en cuál estás. */
const tiraDeModulos = (dip, aqui) => `
  <nav class="tira-modulos" aria-label="Los ocho módulos del ${esc(dip.corto)}">
    ${dip.modulos.map((m) => `<a style="--p:${m.color}" href="${SITIO}/programas/${m.apodo}.html"
      title="Módulo ${m.orden} · ${esc(m.nombre)}"${m.apodo === aqui ? ' aria-current="page"' : ''}
      >${m.orden}</a>`).join('')}
  </nav>`;

/** Un importe en bolívares, como se escribe en Venezuela: 93.280,80. */
const bolivares = (n) => new Intl.NumberFormat('es-VE',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));

/** Una fecha larga y en letras: «15 de octubre de 2026». */
const enLetras = (iso, conAno = true) => new Date(iso + 'T00:00:00')
  .toLocaleDateString('es-ES', conAno
    ? { day: 'numeric', month: 'long', year: 'numeric' }
    : { day: 'numeric', month: 'long' });

/* La tarjeta de compra del hero, que es el sitio más valioso de la página.
   ═══════════════════════════════════════════════════════════════════════════
   El hero del diplomado medía 473 px y TODO —título, descripción, píldoras y
   botones— vivía en el 45 % izquierdo. Los ~700 px de la derecha eran degradado
   y nada más. Domestika, Hotmart, Whop y Coursera ponen ahí exactamente esto:
   precio, fecha, y un botón.

   El precio no se escribe a mano, se pinta desde la base y con la tasa del BCV
   del día, así que no puede quedarse viejo — que era el miedo por el que no se
   publicaba. El bolívar manda porque es lo que la persona paga; el dólar va
   pequeño y como equivalente, calculado bolívares ÷ tasa del dólar y NUNCA
   asumiendo que un euro es un dólar: hoy 100 € son 115,90 $, no 100.

   Sin convocatoria abierta no se deja el hueco en blanco ni se vuelve a
   esconder el dato: se dice que no hay fecha todavía y se recoge un correo.
   Eso también es una respuesta. */
function tarjetaDeCompra(dip, conv) {
  const cta = `<a class="btn block compra-cta" href="${SITIO}/contacto.html?d=${esc(dip.apodo)}"
        >Inscribirme en el diplomado</a>`;
  const garantias = `<ul class="compra-garantias">
      <li><span class="material-symbols-outlined" aria-hidden="true">verified</span>
        Certificado verificable</li>
      <li><span class="material-symbols-outlined" aria-hidden="true">videocam</span>
        Clases en vivo, y quedan grabadas</li>
      <li><span class="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
        Un certificado por cada módulo</li>
    </ul>`;

  if (!conv) {
    return `<aside class="compra" aria-label="Próxima convocatoria">
    <span class="ojal">Próxima convocatoria</span>
    <p class="compra-sinfecha">Todavía no hay fecha confirmada.</p>
    <p class="tiny muted">Déjanos tu correo y te avisamos en cuanto se abra, con el precio y el
      horario. Sin más correos que ése.</p>
    <form class="compra-avisame" data-diplomado="${esc(dip.apodo)}">
      <label class="ojal" for="av-${esc(dip.apodo)}">Tu correo</label>
      <div class="compra-avisame-fila">
        <input type="email" id="av-${esc(dip.apodo)}" required autocomplete="email"
          placeholder="tu@correo.com" aria-label="Tu correo electrónico">
        <button class="btn" type="submit">Avísame</button>
      </div>
      <div class="compra-aviso" role="status" aria-live="polite"></div>
    </form>
    ${garantias}
  </aside>`;
  }

  const quedan = conv.quedan != null && conv.cupos != null && conv.quedan > 0
    ? `<p class="compra-cupos"><span class="material-symbols-outlined" aria-hidden="true">group</span>
         Quedan ${conv.quedan} de ${conv.cupos} cupos</p>` : '';

  const precio = conv.precio_bs != null
    ? `<p class="compra-precio"><span class="compra-moneda">Bs</span>${esc(bolivares(conv.precio_bs))}</p>
       <p class="compra-equivale">${conv.precio_usd != null
          ? `≈ $${esc(bolivares(conv.precio_usd))} · ` : ''}${esc(conv.precio_eur)} €
         <span class="compra-tasa">Tasa BCV del ${esc(enLetras(conv.tasa_fecha, false))}</span></p>`
    : `<p class="compra-precio-pendiente">Escríbenos por el precio de esta convocatoria.</p>`;

  return `<aside class="compra" aria-label="Convocatoria abierta">
    <span class="ojal">Empieza el ${esc(enLetras(conv.fecha, false))}</span>
    ${conv.titulo ? `<p class="compra-titulo">${esc(conv.titulo)}</p>` : ''}
    ${precio}
    <ul class="compra-datos">
      <li>${dip.modulos.length} módulos${conv.horario ? ` · ${esc(conv.horario)}` : ''}</li>
      ${conv.modalidad ? `<li>${esc(conv.modalidad)}</li>` : ''}
    </ul>
    ${quedan}
    ${cta}
    ${conv.nota ? `<p class="tiny muted compra-nota">${esc(conv.nota)}</p>` : ''}
    ${garantias}
  </aside>`;
}

/* La barra de garantías, justo debajo del hero.
   Cuatro hechos permanentes que contestan lo que se pregunta antes de seguir
   leyendo. Es el patrón que Hotmart llama «sales_arguments»: no vende, quita
   dudas, y por eso va lo más arriba posible. */
const barraGarantias = (dip) => `
<section class="franja-garantias">
  <div class="dentro">
    <ul class="garantias">
      <li><span class="material-symbols-outlined" aria-hidden="true">verified</span>
        <b>Certificado verificable</b><span>con código y QR, comprobable por cualquiera</span></li>
      <li><span class="material-symbols-outlined" aria-hidden="true">videocam</span>
        <b>Clases en vivo</b><span>y quedan grabadas, por si no puedes ese día</span></li>
      <li><span class="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
        <b>${dip.modulos.length} certificados</b><span>uno por módulo, más el diploma final</span></li>
      <li><span class="material-symbols-outlined" aria-hidden="true">public</span>
        <b>Desde cualquier país</b><span>en línea, en vivo y con las clases grabadas</span></li>
    </ul>
  </div>
</section>`;

/* Para quién es. Tres perfiles concretos, no adjetivos: quien se reconoce en
   uno sabe en la primera línea si esto va con él. Si un diplomado no los tiene
   escritos, la sección no sale — mejor nada que un relleno. */
const paraQuienEs = (dip) => !dip.paraQuien ? '' : `
<section class="franja">
  <div class="dentro">
    <span class="ojal">Para quién es</span>
    <h2 style="margin-top:var(--e0)">Esto es para ti si te reconoces aquí</h2>
    <div class="perfiles">
      ${dip.paraQuien.map(([icono, quien, detalle]) => `<div class="card perfil">
        <span class="material-symbols-outlined perfil-ico" aria-hidden="true">${icono}</span>
        <h3>${esc(quien)}</h3>
        <p>${esc(detalle)}</p>
      </div>`).join('')}
    </div>
  </div>
</section>`;

/* Qué vas a lograr. Resultados que se pueden comprobar, cada uno salido de un
   módulo que existe. Ninguno promete un sueldo ni un empleo: eso no depende
   de la escuela y prometerlo es justo lo que hace que no te crean el resto. */
const queLograras = (dip) => !dip.lograras ? '' : `
<section class="franja tenue">
  <div class="dentro">
    <span class="ojal">Qué vas a lograr</span>
    <h2 style="margin-top:var(--e0)">Al terminar sabrás hacer esto</h2>
    <ul class="logros">
      ${dip.lograras.map((l) => `<li>
        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
        ${esc(l)}</li>`).join('')}
    </ul>
  </div>
</section>`;

/* Quién enseña.
   ═══════════════════════════════════════════════════════════════════════════
   Las seis referencias lo ponen, con foto y una credencial EN NÚMEROS —«ocho
   años gestionando pauta para cuarenta marcas», nunca «profesional con amplia
   experiencia»—. Aquí la sección está construida y vacía, y sale sólo cuando
   haya a quién poner: en el temario no hay ni un profesor, y no se inventa a
   una persona ni se le atribuyen méritos que nadie ha comprobado.

   Para llenarla hacen falta tres cosas por profesor: nombre y apellido, una
   foto, y una credencial que sea un número. */
const quienEnsena = (dip) => !(dip.profesores && dip.profesores.length) ? '' : `
<section class="franja">
  <div class="dentro">
    <span class="ojal">Quién enseña</span>
    <h2 style="margin-top:var(--e0)">Da clase quien vive de esto</h2>
    <div class="profes">
      ${dip.profesores.map((p) => `<div class="card profe">
        ${p.foto ? `<img src="${esc(p.foto)}" alt="" width="72" height="72" loading="lazy">` : ''}
        <div><h3>${esc(p.nombre)}</h3>
          <p class="profe-credencial">${esc(p.credencial)}</p>
          ${p.modulos ? `<p class="tiny muted">${esc(p.modulos)}</p>` : ''}</div>
      </div>`).join('')}
    </div>
  </div>
</section>`;

/* El mismo botón, otra vez, después del temario.
   Las seis referencias repiten el CTA entre dos y cinco veces, con el TEXTO
   IDÉNTICO. Aquí van tres: en la tarjeta del hero, aquí —justo cuando alguien
   acaba de leerse los ocho módulos y está decidiendo— y al cerrar. */
const ctaRepetido = (dip, conv) => `
    <div class="cta-medio">
      <a class="btn" href="${SITIO}/contacto.html?d=${esc(dip.apodo)}"
        >Inscribirme en el diplomado</a>
      ${conv && conv.fecha
        ? `<p class="tiny muted">Empieza el ${esc(enLetras(conv.fecha, false))}${
            conv.quedan != null && conv.quedan > 0 ? ` · quedan ${conv.quedan} cupos` : ''}.</p>`
        : '<p class="tiny muted">Todavía sin fecha: escríbenos y te avisamos en cuanto se abra.</p>'}
    </div>`;

/* El certificado, particularizado.
   ═══════════════════════════════════════════════════════════════════════════
   Antes esta página repetía LITERAL el bloque de la portada, con las mismas
   cifras 529/58/7: en una sola visita se veía dos veces lo mismo. Aquí se
   cuenta el certificado DE ESTE diplomado —cuántos lleva emitidos, qué dice—
   y el verificador queda donde ya está, que es su pantalla. */
const certificadoDelDiplomado = (dip) => `
<section class="franja">
  <div class="dentro estrecho">
    <span class="ojal">Lo que te llevas</span>
    <h2 style="margin-top:var(--e0)">${dip.modulos.length} certificados, no uno</h2>
    <p class="entrada">Cada módulo del ${esc(dip.corto)} se certifica por separado en cuanto lo
      terminas, así que no hay que esperar al final para tener algo que enseñar. Al completarlos
      todos se emite además el diploma del diplomado. De este programa se han emitido
      ${esc(dip.diplomas)} diplomas de cierre a ${esc(dip.personas)} personas.</p>
    <p>Todos llevan un código único y un QR: quien lo reciba —una empresa que va a contratar, un
      cliente— <a href="${SITIO}/plataforma/verificar.html">lo comprueba en el verificador</a>
      sin crear ninguna cuenta.</p>
  </div>
</section>`;

/* Opiniones de quien ya lo hizo.
   ═══════════════════════════════════════════════════════════════════════════
   Las seis referencias las llevan, y es de lo que más pesa al decidir. La
   sección está construida y HOY NO SALE: no hay ni un testimonio recogido, y
   un testimonio inventado —o «adaptado»— es exactamente lo que no se puede
   hacer aquí. El producto de esta escuela es un certificado que cualquiera
   puede comprobar; falsear una reseña destruye justo eso.

   Para llenarla hace falta pedírselos a los graduados. Skool y Whop añaden el
   dato antifraude —«sigue siendo miembro un mes después», «escrita 22 días
   después de comprar»—; aquí el equivalente honesto es la promoción en la que
   estuvo, que además se puede comprobar contra su certificado.

   Cada opinión: nombre y apellido, qué hace ahora, la promoción, y el texto. */
const opiniones = (dip) => !(dip.opiniones && dip.opiniones.length) ? '' : `
<section class="franja tenue">
  <div class="dentro">
    <span class="ojal">Opiniones</span>
    <h2 style="margin-top:var(--e0)">Lo que dicen quienes ya lo hicieron</h2>
    <div class="resenas">
      ${dip.opiniones.map((o) => `<figure class="card resena">
        <blockquote><p>${esc(o.texto)}</p></blockquote>
        <figcaption>
          ${o.foto ? `<img src="${esc(o.foto)}" alt="" width="44" height="44" loading="lazy">` : ''}
          <div><b>${esc(o.nombre)}</b>
            ${o.hace ? `<span>${esc(o.hace)}</span>` : ''}
            ${o.promocion ? `<span class="resena-cuando">${esc(o.promocion)}</span>` : ''}</div>
        </figcaption>
      </figure>`).join('')}
    </div>
  </div>
</section>`;

/* Las preguntas, aquí mismo y no en otra página.
   ═══════════════════════════════════════════════════════════════════════════
   Whop, Domestika y Coursera las ponen en la propia página de producto, y con
   razón: quien está decidiendo no se va a otra pantalla a resolver una duda,
   se va y ya. Aquí van las seis que se preguntan antes de inscribirse, no las
   diecisiete de la página general.

   Se reutiliza el mismo acordeón de la página de preguntas —mismo marcado,
   mismo «+» y «−»— para que se comporte igual en los dos sitios. No lleva
   datos estructurados: la FAQPage completa es la otra página, y declarar dos
   le dice a Google que el sitio se repite. */
const preguntasDelDiplomado = (dip, conv) => `
<section class="franja">
  <div class="dentro estrecho">
    <span class="ojal">Antes de decidirte</span>
    <h2 style="margin-top:var(--e0)">Lo que se suele preguntar</h2>
    <div class="card">
      ${[
        ['¿Puedo cursar un módulo suelto, sin hacer el diplomado entero?',
         `Sí. Cada uno de los ${dip.modulos.length} módulos se certifica por separado y se puede `
         + 'cursar solo. El diploma del diplomado se emite a quien los completa todos.'],
        ['¿Las clases son en vivo o grabadas?',
         'En vivo, y quedan grabadas. Si no puedes asistir un día, la ves después; no se pierde '
         + 'la clase.'],
        ['¿Puedo cursarlo desde otro país?',
         'Sí. Las clases son en vivo y en línea, y quedan grabadas: el diplomado se sigue desde '
         + 'cualquier país, con el mismo certificado verificable.'],
        ['¿Qué certificado me llevo?',
         `Uno por cada módulo que termines —${dip.modulos.length} en total— más el diploma del `
         + 'diplomado al completarlos. Todos con código y QR: cualquiera puede comprobarlos en '
         + 'el verificador sin crear cuenta.'],
        ['¿Cuánto cuesta?',
         conv && conv.precio_bs != null
           ? `Esta convocatoria cuesta Bs ${bolivares(conv.precio_bs)}`
             + (conv.precio_usd != null ? ` (≈ $${bolivares(conv.precio_usd)})` : '')
             + `, a la tasa del BCV del ${enLetras(conv.tasa_fecha, false)}. El precio está `
             + 'arriba, en la tarjeta, y se actualiza solo con la tasa del día.'
           : 'El precio se publica en la tarjeta de arriba en cuanto se abre la convocatoria. '
             + 'Si todavía no hay fecha, déjanos tu correo ahí y te lo mandamos con ella.'],
        ['¿Y si empiezo y no puedo seguir?',
         'Escríbenos. Los módulos se certifican uno a uno, así que lo que ya terminaste queda '
         + 'certificado y se puede retomar en otra promoción desde donde lo dejaste.'],
      ].map(([q, a]) => `<details class="pregunta">
        <summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}
    </div>
    <p class="tiny muted" style="margin-top:var(--e2)">¿Otra cosa?
      <a href="${SITIO}/contacto.html?d=${esc(dip.apodo)}">Escríbenos</a> o mira
      <a href="${SITIO}/preguntas-frecuentes.html">todas las preguntas</a>.</p>
  </div>
</section>`;

/* El cierre: el mismo botón por tercera vez, y nada más. */
const cierreDelDiplomado = (dip, conv) => `
<section class="franja tenue">
  <div class="dentro estrecho centrado" style="text-align:center">
    <h2 style="margin-top:0">¿Te decides?</h2>
    <p class="entrada" style="margin-inline:auto">${conv && conv.fecha
      ? `La próxima convocatoria empieza el ${esc(enLetras(conv.fecha))}.`
      : 'Escríbenos y te avisamos en cuanto se abra la próxima convocatoria.'}</p>
    <div class="portada-manos" style="justify-content:center;margin-bottom:0">
      <a class="btn" href="${SITIO}/contacto.html?d=${esc(dip.apodo)}"
        >Inscribirme en el diplomado</a>
    </div>
  </div>
</section>`;

/** La próxima convocatoria, dicha en una línea. O nada.
 *
 *  Es la urgencia legítima que pide el punto 3.4 de la auditoría: no un reloj
 *  que se reinicia, sino una fecha real que el equipo escribió en
 *  Configuración y que aguanta que alguien llame a preguntar. Sale en la
 *  portada y en la ficha de cada diplomado, y la base ya la devuelve como null
 *  cuando ya pasó, así que aquí no hay condición de fecha: si viene, se pinta.
 *
 *  «15 de octubre» y no «2026-10-15»: es para leerla, no para ordenarla. */
function lineaConvocatoria(temario) {
  const c = temario && temario.convocatoria;
  if (!c || !c.fecha) return '';
  const dia = new Date(c.fecha + 'T00:00:00').toLocaleDateString('es-ES',
    { day: 'numeric', month: 'long' });
  const que = c.titulo ? ` · ${esc(c.titulo)}` : '';
  const nota = c.nota ? ` <span class="conv-nota">${esc(c.nota)}</span>` : '';
  return `<span class="material-symbols-outlined" aria-hidden="true">event_available</span>
      <b>Próxima convocatoria: ${esc(dia)}</b>${que}${nota}`;
}

/** El bloque del certificado, que es el argumento de venta que sí es cierto.
 *
 *  `sinCifras` existe por la portada. Desde que las cifras subieron al titular,
 *  repetirlas aquí abajo sería decir el mismo número dos veces en la misma
 *  página, y un dato repetido pesa menos que dicho una sola vez. En las demás
 *  páginas —las de módulo, las de diplomado— no hay banda arriba, así que
 *  siguen apareciendo. */
/* Que se pueda comprobar AQUÍ, y no que se prometa que se puede.
   ═══════════════════════════════════════════════════════════════════
   Esto era un botón que llevaba a otra pantalla. Y «nuestros
   certificados son verificables» lo escribe cualquiera en su web: es
   exactamente el tipo de frase que no prueba nada porque no cuesta nada
   decirla. Lo que no puede copiar quien no lo tiene es el campo: se
   escribe un código —o una cédula— y sale el nombre, el programa y la
   fecha, de la base, delante de quien mira.
   
   Es lo único de esta página que FUNCIONA en vez de contar. Por eso se
   sube desde el final hasta aquí, y por eso lleva su propio ejemplo:
   quien no tiene un código a mano puede probar igual.
   
   Funciona sin JavaScript propio: el formulario va por GET a la pantalla
   de verificar, que ya sabe leer «?codigo=» y consultar sola. Estas
   páginas no cargan app.js, así que un campo que necesitara JS aquí
   sería un campo muerto.
   
   El marcador del campo es corto —«Código o cédula»— porque en un móvil
   de 390 px el campo mide 225 y el nombre largo se cortaba a la mitad.
   El nombre entero sigue en el aria-label, que es lo que oye quien usa
   lector de pantalla, y en el pie de debajo.
   
   Sin comillas invertidas en este comentario: está DENTRO de una
   plantilla de JavaScript, y una sola cierra la cadena a mitad. */
const bloqueCertificado = (temario, dentro, sinCifras) => `
<section class="franja tenue">
  <div class="dentro estrecho centrado" style="text-align:center">
    <span class="ojal">Lo que te llevas</span>
    <h2>Un certificado que cualquiera puede comprobar</h2>
    <p class="entrada" style="margin-left:auto;margin-right:auto">Cada certificado del CEM lleva
      un código único y un QR. Quien lo reciba —una empresa que va a contratar, un cliente—
      escribe ese código o la cédula y ve ahí mismo si es auténtico, a nombre de quién está y de
      qué es. Sin crear ninguna cuenta.</p>
    ${sinCifras ? '' : `<div class="cifras-casa" style="margin:var(--e3) 0">
      <div><b>${esc(temario.totales.certificados)}</b><span>certificados comprobables</span></div>
      <div><b>+${ESCUELA.graduados}</b><span>alumnos graduados</span></div>
      <div><b>${esc(temario.totales.promociones)}</b><span>promociones</span></div>
    </div>`}

    <form class="verificar-aqui" action="${SITIO}/plataforma/verificar.html" method="get">
      <label for="codigoPortada" class="ojal" style="margin-bottom:var(--e0)">
        Compruébalo ahora</label>
      <div class="verificar-fila">
        <input type="search" id="codigoPortada" name="codigo" required
          placeholder="Código o cédula"
          aria-label="Código del certificado o cédula">
        <button class="btn" type="submit">
          <span class="material-symbols-outlined" aria-hidden="true">verified</span>
          Verificar</button>
      </div>
      <p class="tiny muted" style="margin:var(--e0) 0 0">Sin crear cuenta. Con la cédula salen
        todos los títulos de esa persona.</p>
    </form>
    ${dentro || ''}
  </div>
</section>`;

function paginaDelModulo(mod, dip, temario) {
  const url = `${SITIO}/programas/${mod.apodo}.html`;
  const urlDip = `${SITIO}/programas/${dip.apodo}.html`;
  /* Antes: «Instagram y TikTok para negocios · Módulo 4 del Diplomado en
     Marketing Digital | CEM International» — CIEN caracteres, de los que
     Google enseña sesenta. Se quedaba en «…Módulo 4 del Diplo». */
  const titulo = tituloQueQuepa([
    `${mod.nombre} en Caracas · Módulo ${mod.orden} de 8 | CEM`,
    `${mod.nombre} en Caracas · Módulo ${mod.orden} | CEM`,
    `${mod.nombre} en Caracas | CEM`,
    `${mod.nombre} · Módulo ${mod.orden} | CEM`,
  ]);
  const descripcion = recortar(`${mod.que} Módulo ${mod.orden} de 8 del ${dip.nombre} del CEM `
    + `en Caracas, con certificado propio y verificable. ${loQueAvala(mod)}`);
  const pasos = [
    { nombre: 'Inicio', url: `${SITIO}/` },
    { nombre: 'Programas', url: `${SITIO}/programas/` },
    { nombre: dip.corto, url: urlDip },
    { nombre: mod.nombre },
  ];
  const hermanos = dip.modulos.filter((x) => x.apodo !== mod.apodo);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [escuelaJsonLd(), migasJsonLd(pasos),
      cursoJsonLd({ nombre: mod.nombre, que: mod.que, url, esParteDe: urlDip })],
  };

  const cuerpo = `
<section class="portada-cem cabecera-tema" style="--mod-color:${mod.color}">
  <div class="dentro">
    ${migas(pasos)}
    <div class="medallon-tema"><span class="material-symbols-outlined" aria-hidden="true"
      >${mod.icono}</span></div>
    <span class="ojal" style="color:${mod.color}">Módulo ${mod.orden} de 8 · ${esc(dip.corto)}</span>
    <h1 class="titular-largo">${esc(mod.nombre)}</h1>
    <p class="lema">${esc(mod.que)}</p>
    ${tiraDeModulos(dip, mod.apodo)}
    <p class="avala"><span class="punto"></span> ${esc(loQueAvala(mod))}</p>
    <div class="portada-manos" style="margin-top:var(--e3)">
      <a class="btn" href="${urlDip}">Ver el diplomado de ${esc(dip.corto)}</a>
      <a class="btn outline" href="${SITIO}/plataforma/verificar.html">Verificar un certificado</a>
    </div>
  </div>
</section>

<section class="franja">
  <div class="dentro estrecho">
    <h2>Se certifica por separado</h2>
    <p>Este módulo forma parte del <a href="${urlDip}">${esc(dip.nombre)}</a>, pero no hay que
      hacer el diplomado entero para tenerlo: al terminarlo se emite un certificado a nombre de
      la persona, con su propio código. Quien completa los ocho recibe además el diploma de
      cierre.</p>
    <p class="tiny muted">El CEM ha graduado a más de ${ESCUELA.graduados} alumnos desde
      ${ESCUELA.fundada}, y los ${esc(temario.totales.certificados)} certificados emitidos desde la
      plataforma se pueden comprobar uno a uno.</p>
  </div>
</section>

<section class="franja tenue">
  <div class="dentro">
    <h2>Los otros módulos del ${esc(dip.corto)}</h2>
    <p class="entrada">Cada uno con su certificado, y en este orden.</p>
    <div class="rejilla-modulos">
      ${hermanos.map((h) => tarjetaModulo(h, dip)).join('')}
    </div>
  </div>
</section>

<section class="franja">
  <div class="dentro estrecho centrado" style="text-align:center">
    <h2>¿Cuándo abre la próxima promoción?</h2>
    <p class="entrada" style="margin-left:auto;margin-right:auto">Las fechas y el precio cambian
      con cada convocatoria, así que no los dejamos escritos aquí para no darte un dato viejo.
      Escríbenos y te decimos los de la que está abierta.</p>
    <div class="portada-manos" style="justify-content:center">
      <a class="btn" href="${SITIO}/plataforma/nosotros.html">Escribirnos</a>
      <a class="btn outline" href="${SITIO}/plataforma/index.html?registro=1">Crear mi cuenta</a>
    </div>
  </div>
</section>`;

  return pagina({ titulo, descripcion, url, cuerpo, jsonLd, activa: 'programas', profundidad: 1 });
}

/* Con «#contacto», que es lo que el botón promete.
   Sin el fragmento, «Preguntar por la próxima promoción» dejaba a la
   persona en la cabecera de una página de filosofía institucional, con
   el formulario al 89 % del desplazamiento. El ancla ya existía en
   nosotros.html; lo que faltaba eran nueve caracteres aquí. */
function paginaDelDiplomado(dip, temario) {
  const conv = (temario.convocatorias || {})[dip.apodo] || null;
  const url = `${SITIO}/programas/${dip.apodo}.html`;
  /* «en Caracas» dentro del título y no al final: es lo que se teclea —«curso
     de marketing digital en Caracas»— y si va al final, se corta. El nombre
     largo del diplomado de IA medía 78 caracteres él solo. */
  const titulo = recortar(`${dip.corto === 'Marketing Digital'
    ? 'Diplomado en Marketing Digital en Caracas'
    : 'Diplomado en Inteligencia Artificial en Caracas'} | CEM`, 62);
  const descripcion = recortar(`${dip.que} Se imparte en Caracas. ${dip.personas} personas lo `
    + `han cursado en ${dip.promociones} promociones, con certificado verificable por módulo.`);
  const pasos = [
    { nombre: 'Inicio', url: `${SITIO}/` },
    { nombre: 'Programas', url: `${SITIO}/programas/` },
    { nombre: dip.corto },
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      escuelaJsonLd(), migasJsonLd(pasos),
      cursoJsonLd({ nombre: dip.nombre, que: dip.que, url }),
      {
        '@type': 'ItemList',
        name: `Módulos del ${dip.nombre}`,
        numberOfItems: dip.modulos.length,
        itemListElement: dip.modulos.map((m) => ({
          '@type': 'ListItem', position: m.orden, name: m.nombre,
          url: `${SITIO}/programas/${m.apodo}.html`,
        })),
      },
    ],
  };

  const color = dip.modulos[0]?.color || '#0091FF';
  const cuerpo = `
<section class="portada-cem cabecera-tema hero-compra" style="--mod-color:${color}">
  <div class="dentro hero-dos">
    <div class="hero-dicho">
      ${migas(pasos)}
      <span class="ojal">Diplomado · ${dip.modulos.length} módulos · certificado por módulo</span>
      <h1 class="titular-largo">${esc(dip.nombre)}</h1>
      <p class="lema">${esc(dip.que)}</p>
      ${tiraDeModulos(dip)}
    </div>
    ${tarjetaDeCompra(dip, conv)}
  </div>
</section>

${barraGarantias(dip)}

${paraQuienEs(dip)}

${queLograras(dip)}

<section class="franja">
  <div class="dentro">
    <h2>Los ${dip.modulos.length} módulos</h2>
    <p class="entrada">En este orden. Cada uno se certifica por separado, así que se puede
      cursar suelto; quien los completa todos recibe además el diploma del diplomado.</p>
    <div class="rejilla-modulos">
      ${dip.modulos.map((m) => tarjetaModulo(m, dip)).join('')}
    </div>
    ${ctaRepetido(dip, conv)}
  </div>
</section>

<section class="franja tenue">
  <div class="dentro">
    <div class="cifras-casa">
      <div><b>${dip.modulos.length}</b><span>módulos, cada uno con su certificado</span></div>
      <div><b>${dip.personas}</b><span>personas lo han cursado</span></div>
      <div><b>${dip.promociones}</b><span>promociones impartidas</span></div>
      <div><b>${dip.diplomas}</b><span>diplomas de cierre emitidos</span></div>
    </div>
  </div>
</section>

${quienEnsena(dip)}

${opiniones(dip)}

${certificadoDelDiplomado(dip)}

${preguntasDelDiplomado(dip, conv)}

${cierreDelDiplomado(dip, conv)}`;

  const html = pagina({ titulo, descripcion, url, cuerpo, jsonLd, activa: 'programas', profundidad: 1 });

  /* El «avísame» del estado sin fecha, sin app.js. Guarda el correo como un
     contacto normal, con el diplomado por el que preguntó, para que quien
     abra Contactos vea exactamente a quién avisar cuando abra la convocatoria. */
  return html.replace('</body>', `<script>
(function () {
  var f = document.querySelector('.compra-avisame');
  if (!f) return;
  var aviso = f.querySelector('.compra-aviso');
  var di = function (clase, texto) {
    aviso.innerHTML = '<div class="nota ' + clase + ' sep"></div>';
    aviso.firstChild.textContent = texto;
  };
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var campo = f.querySelector('input');
    var correo = campo.value.trim();
    if (!correo || correo.indexOf('@') < 1) { di('err', 'Escribe un correo para poder avisarte.'); return; }
    var boton = f.querySelector('button');
    boton.disabled = true;
    di('', 'Un momento…');
    fetch('${BASE}/rest/v1/rpc/cem_dejar_contacto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: '${CLAVE}',
                 Authorization: 'Bearer ${CLAVE}' },
      body: JSON.stringify({
        p_nombre: 'Avisar cuando abra', p_email: correo,
        p_interes: f.dataset.diplomado,
        p_mensaje: 'Pidió que le avisen cuando se abra la convocatoria.',
        p_origen: 'aviso-convocatoria'
      })
    }).then(function (r) {
      if (!r.ok) throw new Error('');
      f.reset();
      if (window.cemMedir) window.cemMedir('avisame', { programa: f.dataset.diplomado || '' });
      di('ok', 'Apuntado. Te escribimos en cuanto haya fecha.');
    }).catch(function () {
      di('err', 'No se pudo guardar. Inténtalo otra vez en un momento.');
    }).then(function () { boton.disabled = false; });
  });
})();
</script>
</body>`);
}

/* Las preguntas que de verdad se hacen, con las respuestas que de verdad sé.
   Ninguna inventa precios ni fechas: cuando la respuesta honesta es «escríbenos»,
   dice «escríbenos». */
const PREGUNTAS = (t) => [
  /* Dos preguntas de sitio, y las dos primeras a propósito: «dónde» y «cómo son
     las clases» son lo que se pregunta antes que el precio cuando se busca un
     curso en una ciudad concreta, y son las que Google lee para entender que
     esto es un centro de Caracas y no un sitio de cursos de cualquier parte.

     Lo que se afirma aquí está medido, no supuesto: los 521 certificados
     emitidos llevan «Caracas» como lugar de expedición. De ahí no se sigue una
     dirección de calle, así que no se pone ninguna —ni aquí ni en el
     `streetAddress` de los datos estructurados. Una dirección inventada es peor
     que ninguna: Google la contrasta con el mapa y deja de fiarse del resto. */
  ['¿Dónde está el CEM?',
   `En Caracas ${ESCUELA.codigoPostal}, estado ${ESCUELA.region}, ${ESCUELA.paisNombre}. Desde `
   + `${ESCUELA.fundada} expide desde aquí sus certificados: los ${t.totales.certificados} `
   + 'emitidos hasta hoy llevan Caracas como lugar de expedición. Para la dirección exacta de '
   + 'la sede y el horario de atención, escríbenos desde '
   + `<a href="${SITIO}/contacto.html">la página de contacto</a>.`],
  ['¿Las clases son presenciales en Caracas o se pueden seguir a distancia?',
   'Las promociones se imparten con clases en vivo, y todo el material queda grabado y '
   + 'disponible en la plataforma, así que se puede seguir el diplomado desde cualquier parte '
   + 'de Venezuela sin perder ninguna clase. El certificado es el mismo en los dos casos. '
   + 'Escríbenos para saber el horario de la convocatoria abierta.'],
  ['¿El certificado del CEM se puede verificar?',
   'Sí. Cada certificado lleva un código único y un código QR. Cualquiera puede comprobar '
   + `en escuelacem.com/plataforma/verificar.html que es auténtico, a nombre de quién está y `
   + `de qué es, sin necesidad de crear una cuenta. Ahora mismo hay ${t.totales.certificados} `
   + 'certificados emitidos y comprobables.'],
  ['¿Puedo cursar un solo módulo o tengo que hacer el diplomado entero?',
   'Cada uno de los ocho módulos de cada diplomado se certifica por separado. Quien hace un '
   + 'solo módulo se lleva igualmente su certificado, con su propio código. Quien los completa '
   + 'todos recibe además el diploma del diplomado.'],
  ['¿Qué diplomados imparte el CEM?',
   'Dos: el Diplomado en Marketing Digital y el Diplomado en Inteligencia Artificial y '
   + 'Producción Digital, de ocho módulos cada uno.'],
  ['¿Desde cuándo existe el CEM?',
   `Desde ${ESCUELA.fundada}. Ha graduado a más de ${ESCUELA.graduados} alumnos, y los `
   + `${t.totales.certificados} certificados emitidos desde la plataforma se comprueban en línea `
   + 'con su código.'],
  /* Aquí estaba «¿Las clases son en línea o presenciales?», que ahora es la
     segunda de la lista y con la respuesta ampliada. Dos preguntas distintas
     con la misma respuesta le dicen a Google que la página se repite. */
  ['¿Cuánto cuesta y cuándo empieza la próxima promoción?',
   'El precio y la fecha están publicados en la página de cada diplomado, arriba a la derecha. '
   + 'El precio se enseña en bolívares a la tasa del BCV del día —se actualiza sola, así que no '
   + 'se queda vieja— con su equivalente en dólares al lado. Si un diplomado todavía no tiene '
   + 'fecha, lo dice y puedes dejar tu correo para que te avisemos en cuanto se abra.'],
  ['Perdí mi certificado. ¿Me lo pueden volver a dar?',
   'Sí. El certificado no vive sólo en el papel: está registrado con su código. Escríbenos con '
   + 'tu nombre y tu cédula y te lo volvemos a emitir con el mismo código.'],
];

/* El cierre no es un aviso, es una puerta.
   ─────────────────────────────────────────────────────────────────────
   Decía «Escríbenos desde la página de contacto» y dejaba el trabajo de
   encontrarla a quien acababa de no encontrar su respuesta. Quien llega
   hasta el final de las preguntas frecuentes es justo quien tiene una
   duda que no está resuelta: es el momento de más intención de toda la
   página, y hasta hoy lo único que había era un enlace en medio de una
   frase. Ahora hay un botón que lleva derecho al formulario. */
/* La página de contacto, que hasta hoy devolvía 404.
   ═══════════════════════════════════════════════════════════════════════════
   Dos respuestas de las preguntas frecuentes decían «escríbenos desde la
   página de contacto». Esa página no existía —/contacto.html, /contacto/ y
   /plataforma/contacto.html daban 404— y la frase ni siquiera era un enlace.
   O sea que a quien acababa de levantar la mano para preguntar el precio se le
   mandaba a un callejón sin salida.

   Se genera aquí, y no en /plataforma/, por dos razones. La primera es que la
   dirección corta es la que se teclea y la que se enlaza. La segunda es la
   velocidad: estas páginas no cargan app.js a propósito —196 KB antes de
   pintar—, así que el formulario llama a la RPC pública directamente con
   fetch. Son treinta líneas y no depende de nada.

   `?d=` viene del botón «Inscribirme» de cada diplomado y rellena el asunto
   solo, para que quien llega desde ahí no tenga que repetir de qué venía. */
function paginaDeContacto(temario) {
  const url = `${SITIO}/contacto.html`;
  const titulo = 'Contacto · CEM International, Caracas';
  const descripcion = recortar('Escríbenos y te contamos el precio, las fechas y el horario de '
    + 'la convocatoria abierta de los diplomados del CEM en Caracas.');
  const pasos = [{ nombre: 'Inicio', url: `${SITIO}/` }, { nombre: 'Contacto' }];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ContactPage',
    name: titulo,
    url,
    about: { '@type': 'EducationalOrganization', name: ESCUELA.nombre, url: `${SITIO}/` },
  };

  const cuerpo = `
<section class="franja">
  <div class="dentro estrecho">
    ${migas(pasos)}
    <span class="ojal">Hablemos</span>
    <h1 style="margin-top:var(--e0)">Escríbenos y te contestamos</h1>
    <p class="entrada">Dinos qué te interesa y te contestamos, normalmente el mismo día. El
      precio y la fecha de cada diplomado están publicados en
      <a href="${SITIO}/programas/">su página</a>; aquí resolvemos lo que no esté ahí.</p>

    <form class="card contacto-form" id="f" novalidate>
      <div class="field"><label for="cNombre">Tu nombre</label>
        <input id="cNombre" name="nombre" autocomplete="name" maxlength="80" required></div>
      <div class="grid g2">
        <div class="field"><label for="cEmail">Tu correo</label>
          <input id="cEmail" name="email" type="email" autocomplete="email" maxlength="120"></div>
        <div class="field"><label for="cTel">Tu teléfono o WhatsApp</label>
          <input id="cTel" name="telefono" type="tel" autocomplete="tel" maxlength="30"></div>
      </div>
      <p class="tiny muted" style="margin:calc(var(--e1) * -1) 0 var(--e2)">Con uno de los dos
        basta. Sin ninguno no podríamos contestarte.</p>
      <div class="field"><label for="cInteres">¿Qué te interesa?</label>
        <select id="cInteres" name="interes">
          <option value="">Lo que sea</option>
          ${temario.diplomados.map((d) =>
            `<option value="${esc(d.apodo)}">${esc(d.nombre)}</option>`).join('')}
          <option value="modulo-suelto">Un módulo suelto</option>
          <option value="certificado">Algo sobre un certificado ya emitido</option>
        </select></div>
      <div class="field"><label for="cMsg">Cuéntanos</label>
        <textarea id="cMsg" name="mensaje" rows="4" maxlength="2000"
          placeholder="Qué te gustaría estudiar, para cuándo, desde dónde escribes…"></textarea></div>
      <div aria-hidden="true" class="visually-hidden">
        <label for="cWeb">No rellenes esto</label>
        <input id="cWeb" name="website" tabindex="-1" autocomplete="off"></div>
      <button class="btn block" type="submit" id="cEnviar">
        <span class="material-symbols-outlined" aria-hidden="true">send</span> Enviar</button>
      <div id="cAviso" role="status" aria-live="polite"></div>
    </form>

    <div class="card contacto-otros">
      <h2 style="margin-top:0">Otras formas de llegar a nosotros</h2>
      <ul class="contacto-lista">
        ${/* Cada texto va en su <span>: el <li> es flex, y sin el span el
             enlace se convertía en una columna aparte del texto que lo rodea
             («se verifica solo, con su código» quedaba partido en el teléfono). */''}
        <li><span class="material-symbols-outlined" aria-hidden="true">location_on</span>
          <span>Caracas ${ESCUELA.codigoPostal}, estado ${esc(ESCUELA.region)}, ${esc(ESCUELA.paisNombre)}</span></li>
        <li><span class="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
          <span>¿Comprobar un certificado? No hace falta escribir:
          <a href="${SITIO}/plataforma/verificar.html">se verifica solo, con su código</a>.</span></li>
        <li><span class="material-symbols-outlined" aria-hidden="true">help</span>
          <span>Puede que ya esté contestado en
          <a href="${SITIO}/preguntas-frecuentes.html">las preguntas frecuentes</a>.</span></li>
      </ul>
    </div>
  </div>
</section>`;

  const html = pagina({ titulo, descripcion, url, cuerpo, jsonLd, profundidad: 0 });

  /* El formulario, sin app.js. `cem_dejar_contacto` es pública y ya valida por
     dentro nombre + (correo o teléfono) y el formato del correo, así que aquí
     sólo hay que avisar antes de molestar al servidor y enseñar lo que diga. */
  return html.replace('</body>', `<script>
(function () {
  var f = document.getElementById('f');
  var aviso = document.getElementById('cAviso');
  var boton = document.getElementById('cEnviar');
  var di = function (clase, texto) {
    aviso.innerHTML = '<div class="nota ' + clase + ' sep"></div>';
    aviso.firstChild.textContent = texto;
  };

  // Si se llega desde el botón de un diplomado, el asunto ya viene puesto.
  var d = new URLSearchParams(location.search).get('d');
  if (d) {
    var sel = document.getElementById('cInteres');
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === d) { sel.selectedIndex = i; break; }
    }
  }

  f.addEventListener('submit', function (e) {
    e.preventDefault();
    if (document.getElementById('cWeb').value) { di('ok', 'Gracias, te escribimos pronto.'); return; }
    var nombre = document.getElementById('cNombre').value.trim();
    var email = document.getElementById('cEmail').value.trim();
    var tel = document.getElementById('cTel').value.trim();
    if (!nombre) { di('err', 'Dinos cómo te llamas, para no escribirte «hola».'); return; }
    if (!email && !tel) { di('err', 'Déjanos un correo o un teléfono, o no podremos contestarte.'); return; }

    boton.disabled = true;
    di('', 'Enviando…');
    fetch('${BASE}/rest/v1/rpc/cem_dejar_contacto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: '${CLAVE}',
                 Authorization: 'Bearer ${CLAVE}' },
      body: JSON.stringify({
        p_nombre: nombre, p_email: email || null, p_telefono: tel || null,
        p_mensaje: document.getElementById('cMsg').value.trim() || null,
        p_interes: document.getElementById('cInteres').value || null,
        p_origen: 'contacto.html'
      })
    }).then(function (r) {
      return r.ok ? r.json() : r.json().then(function (j) { throw new Error(j.message || ''); });
    }).then(function () {
      f.reset();
      if (window.cemMedir) window.cemMedir('contacto', { programa: document.getElementById('cInteres').value || '' });
      di('ok', 'Recibido. Te escribimos pronto, normalmente el mismo día.');
    }).catch(function (err) {
      di('err', err.message || 'No se pudo enviar. Inténtalo otra vez en un momento.');
    }).then(function () { boton.disabled = false; });
  });
})();
</script>
</body>`);
}

function paginaDePreguntas(temario) {
  const url = `${SITIO}/preguntas-frecuentes.html`;
  const titulo = 'Preguntas frecuentes · Diplomados del CEM en Caracas';
  const descripcion = recortar('Dónde está el CEM, cómo se verifica un certificado, si se puede '
    + 'cursar un módulo suelto y qué diplomados se imparten en Caracas.');
  const pasos = [{ nombre: 'Inicio', url: `${SITIO}/` }, { nombre: 'Preguntas frecuentes' }];
  const qa = PREGUNTAS(temario);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [escuelaJsonLd(), migasJsonLd(pasos), {
      '@type': 'FAQPage',
      mainEntity: qa.map(([p, r]) => ({
        '@type': 'Question', name: p,
        acceptedAnswer: { '@type': 'Answer', text: r },
      })),
    }],
  };

  /* Un acordeón sobre papel, y no ocho bloques sueltos sobre el fondo.
     ═══════════════════════════════════════════════════════════════════════
     Antes eran ocho `<section>` con un h2 y un párrafo, uno detrás de otro,
     flotando directamente sobre la luz de color del fondo. Sin nada debajo que
     los sostuviera se leía como un documento pegado encima de la página, y con
     las ocho respuestas abiertas a la vez había que recorrer toda la pantalla
     para encontrar la que uno venía a leer.

     Ahora es el acordeón que ya existe en la casa —`.pregunta`, el mismo de la
     portada—: se lee la lista de preguntas de un vistazo y se abre la que
     interesa. La primera va abierta para que se entienda que se abren.

     Va dentro de una `.caja` con su relleno: papel debajo del texto. Y la
     medida se queda en 760, que es la de lectura. */
  const cuerpo = `
<main class="pub-main" style="max-width:820px">
  ${migas(pasos)}
  <h1>Preguntas frecuentes</h1>
  <p class="entrada">Lo que más nos preguntan, contestado sin rodeos. Pulsa la que
    te interese.</p>

  <div class="caja" style="padding:var(--e1) var(--e3);margin-top:var(--e3)">
    ${qa.map(([p, r], i) => `<details class="pregunta"${i === 0 ? ' open' : ''}>
      <summary>${esc(p)}</summary>
      <p>${esc(r)}</p>
    </details>`).join('')}
  </div>

  <div class="caja" style="padding:var(--e3);margin-top:var(--e3);text-align:center">
    <h2 style="margin-top:0">¿No está tu pregunta?</h2>
    <p class="entrada" style="margin-inline:auto">Escríbenos y te contestamos, normalmente el
      mismo día. El precio y las fechas ya están en la página de cada diplomado.</p>
    <div class="portada-manos" style="justify-content:center;margin-bottom:0">
      <a class="btn" href="${SITIO}/contacto.html">Escribirnos</a>
      <a class="btn outline" href="${SITIO}/programas/">Ver los diplomados y sus precios</a>
    </div>
  </div>
</main>`;

  return pagina({ titulo, descripcion, url, cuerpo, jsonLd, profundidad: 0 });
}

/* La portada del dominio, que hasta hoy no existía.
   ═══════════════════════════════════════════════════════════════════════════
   `escuelacem.com/` era un redirector de JavaScript: 3 KB, sin un <h1>, con un
   canonical apuntando a /plataforma/inicio.html. Y ésa es LA dirección del
   sitio —la que se teclea, la que se pone en una tarjeta, la que enlaza
   cualquiera que hable de la escuela—. Toda esa fuerza llegaba a una página de
   paso y se quedaba ahí, porque una redirección de JavaScript no la traslada.

   Ahora `/` es la portada de verdad, con el texto dentro del HTML, y es
   `/plataforma/inicio.html` la que apunta aquí con su canonical. La dirección
   corta se queda con la autoridad, que es como debe ser.

   Lo que NO cambia: los tableros guardados. El tablero de proyectos se guarda
   como `escuelacem.com/?p=<identificador>` y el propio tablero le dice a la
   gente «guarda esta URL». Ese desvío sigue igual, sólo que ahora únicamente
   se dispara cuando viene un `?p=`; sin él, se ve la portada en vez de un
   parpadeo. */
/* Un solo botón, y esto era lo que sobraba.
   ═══════════════════════════════════════════════════════════════════
   Al lado de «Ver los dos diplomados» había un «Verificar un
   certificado», y le estaba robando la atención al único botón que
   importa aquí. Además sirve a OTRA persona: verificar lo usa un
   empleador comprobando a alguien, o un egresado que perdió su papel —
   no quien está decidiendo si estudiar. Sigue en el menú de arriba,
   que es su sitio, y más abajo hay un bloque entero dedicado. */
/* Lo que hacía falta saber y no estaba en ninguna parte.
   ─────────────────────────────────────────────────────────────────
   Ni la duración, ni si las clases son en vivo, ni si hay que estar en
   Caracas. Estaba contestado en las preguntas frecuentes, o sea a dos
   pantallas de distancia de donde se decide. El precio y las fechas
   siguen sin publicarse —cambian con cada convocatoria y un dato viejo
   es peor que ninguno—, pero esto no cambia nunca. */
/* Las cifras, pegadas al titular y no en una franja aparte.
   ─────────────────────────────────────────────────────────────────
   Estaban solas en una banda de 178 px para decir ocho palabras, tan
   lejos del titular que no probaban nada de lo que el titular afirma.
   Aquí, debajo, son lo que sostiene la frase de arriba.
   
   Son TRES y no cuatro. La cuarta era «${ESCUELA.fundada} · desde», que ya
   está dicha en el ojal de arriba —«desde ${ESCUELA.fundada}»— y encima se
   leía al revés, con el año encima de la palabra. Repetida partía la
   rejilla en 3+1 y dejaba una cifra suelta en una segunda fila. */
/* Dónde está esto, dicho en el cuerpo de la página y no sólo en el <title>.
   ═══════════════════════════════════════════════════════════════════════════
   Google no se fía de una ciudad que sólo aparece en la etiqueta del título:
   eso lo escribe cualquiera. Lo que le da peso local es que la ciudad esté en
   el texto que lee una persona, con algo comprobable al lado —aquí, que los
   certificados emitidos llevan Caracas como lugar de expedición.
   
   Y por eso mismo no hay dirección de calle ni teléfono inventados: son el
   tipo de dato que Google contrasta, y uno falso hace que deje de creerse
   también lo que sí es verdad. Cuando la sede tenga ficha, va aquí y en el
   «streetAddress» de los datos estructurados, los dos a la vez. */
/* Sólo los enlaces guardados del tablero de proyectos —escuelacem.com/?p=…—
   se desvían. Antes se desviaba TODO el mundo, y por eso esta dirección no
   tenía contenido que un buscador pudiera leer. */
/* Los países de la portada, los mismos que enseña /plataforma/inicio.html y
   que se eligen en Configuración. Si la base no contesta, la sección no sale:
   una portada sin mapas es mejor que una portada que no se genera. */
async function traerPaises() {
  try {
    const res = await fetch(`${BASE}/rest/v1/rpc/cem_paises_de_la_portada`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CLAVE, Authorization: `Bearer ${CLAVE}` },
      body: '{}',
    });
    if (!res.ok) throw new Error(String(res.status));
    const codigos = await res.json();
    return Array.isArray(codigos) ? codigos.filter((c) => /^[A-Z]{2}$/.test(c)) : [];
  } catch (e) {
    console.warn(`  ! Sin países para la portada (${e.message}): la sección de mapas no sale.`);
    return [];
  }
}

function paginaDeInicio(temario) {
  const url = `${SITIO}/`;
  /* El título, por debajo de los 60 caracteres que enseña Google.
     ─────────────────────────────────────────────────────────────────────────
     Éste medía 77 y se cortaba justo donde iba «en Venezuela»: la palabra por
     la que más falta hace que aparezca era la que desaparecía. */
  /* «En línea» y no «en Caracas» desde el 22 de octubre de 2026, por decisión
     del dueño: la portada cuenta una escuela con presencia en nueve países, y
     el título que enseña Google tiene que decir lo mismo. La ciudad sigue en
     los datos estructurados (la dirección de la escuela), que es donde la
     busca Google para la búsqueda local. */
  const titulo = 'Diplomados en marketing digital e IA en línea | CEM';
  const descripcion = recortar(`Diplomados en línea de marketing digital e IA: clases en `
    + `vivo, un certificado verificable por módulo y más de ${ESCUELA.graduados} graduados `
    + `desde ${ESCUELA.fundada}.`);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      escuelaJsonLd(),
      sitioJsonLd(),
      {
        '@type': 'ItemList',
        name: 'Diplomados del CEM',
        numberOfItems: temario.diplomados.length,
        itemListElement: temario.diplomados.map((d, i) => ({
          '@type': 'ListItem', position: i + 1, name: d.nombre,
          url: `${SITIO}/programas/${d.apodo}.html`,
        })),
      },
    ],
  };

  /* La portada, con aire de futuro y alcance global (22 de octubre de 2026).
     ═══════════════════════════════════════════════════════════════════════
     Lo que pidió el dueño, en tres vueltas: «más futurista», con los mapas
     de los países, sin el bloque de los dos diplomados —solo, se veía
     vacío—, y que se sienta global y premium, no «impartido desde Caracas».

     · Dos versiones, oscura y clara, con el MISMO marcado: TEMA_PORTADA
       decide cuál sale. Cada una redefine los tokens de la casa sobre su body
       (body.ini-oscura / body.ini-clara), y la cabecera, el pie, los
       flotantes y el chat de Cemi se pintan con ellos sin una regla propia.
     · Arriba, un globo de puntos que gira (plataforma/assets/globo.js) con
       los países de Configuración encendidos y unidos por arcos.
     · Lo que se ofrece son los dieciséis programas, cada uno con su icono y
       su color de siempre.
     · Caracas queda como dato —la sede en la ficha—, no como argumento. El
       título que enseña Google y los datos estructurados siguen diciendo
       Caracas: lo que posiciona la búsqueda local no se toca sin decidirlo.

     Lo que NO hay, a propósito: fotos de archivo, testimonios ni logotipos
     de empresas. No tenemos ninguno de verdad. Cada cifra sale de la base. */
  const tc = temario.totales;
  const paises = (temario.paises || []).filter((c) => CONTORNOS[c]);
  const enLetra = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve',
    'diez', 'once', 'doce'][paises.length] || String(paises.length);
  const modulos = temario.diplomados.flatMap((d) => d.modulos.map((m) => ({ ...m, dip: d })));
  const preguntas = PREGUNTAS(temario);
  const destacadas = [3, 2, 7, 4].map((i) => preguntas[i]).filter(Boolean);
  const conv = temario.convocatoria && temario.convocatoria.fecha
    ? new Date(temario.convocatoria.fecha + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
    : '';

  const cuerpo = `
<section class="ini-heroe">
  <div class="ini-aurora" aria-hidden="true"></div>
  <div class="ini-suelo" aria-hidden="true"></div>
  <div class="ini-dentro ini-heroe-rejilla">
    <div class="ini-heroe-texto">
      <p class="ini-hud"><span class="ini-punto" aria-hidden="true"></span>En línea y en vivo
        ${paises.length > 1 ? `<span class="ini-hud-sep" aria-hidden="true">/</span> ${paises.length} países` : ''}
        <span class="ini-hud-sep" aria-hidden="true">/</span> Desde ${ESCUELA.fundada}</p>
      <h1>Diplomados en <span class="ini-brillo">marketing digital e inteligencia artificial</span>,
        con certificado verificable</h1>
      <p class="ini-lema">Formación en vivo y en línea${paises.length > 1 ? `, con clases en ${enLetra}
        países` : ''}. Dos diplomados de ocho módulos: cada módulo se certifica por separado, y su
        certificado se comprueba con un código desde cualquier lugar.</p>
      <div class="ini-manos">
        <a class="ini-boton" href="${SITIO}/programas/">Ver los programas
          <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></a>
        <a class="ini-boton ini-vidrio" href="#verificar">
          <span class="material-symbols-outlined" aria-hidden="true">verified</span>
          Verificar un certificado</a>
      </div>
      <ul class="ini-hechos">
        <li><span class="material-symbols-outlined" aria-hidden="true">videocam</span>
          Clases en vivo, y quedan grabadas</li>
        <li><span class="material-symbols-outlined" aria-hidden="true">public</span>
          ${paises.length > 1 ? `En línea, en ${enLetra} países` : 'Desde cualquier parte de Venezuela'}</li>
        <li><span class="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
          Un certificado por módulo</li>
        ${lineaConvocatoria(temario) ? `<li class="conv">${lineaConvocatoria(temario)}</li>` : ''}
      </ul>
    </div>
    <div class="ini-globo" aria-hidden="true">
      <canvas class="ini-globo-lienzo" data-paises="${esc(paises.join(','))}"></canvas>
      <div class="ini-dato ini-dato-1"><span class="material-symbols-outlined">sensors</span>Clases en vivo</div>
      <div class="ini-dato ini-dato-2"><span class="material-symbols-outlined">verified</span>Certificado verificable</div>
      ${paises.length > 1 ? `<div class="ini-dato ini-dato-3"><span class="material-symbols-outlined">language</span>${paises.length} países</div>` : ''}
    </div>
  </div>
  <div class="ini-dentro">
    <dl class="ini-cifras">
      <div><dt>Alumnos graduados</dt><dd>+${ESCUELA.graduados}</dd></div>
      <div><dt>Países</dt><dd>${paises.length || 1}</dd></div>
      <div><dt>Programas</dt><dd>${modulos.length}</dd></div>
      <div class="ini-alianza"><dt>Alianzas</dt>
        <dd><span class="material-symbols-outlined" aria-hidden="true">handshake</span><span>${esc(ESCUELA.alianzas)}<small>${esc(ESCUELA.aval)}</small></span></dd></div>
    </dl>
  </div>
</section>

<section class="ini-franja" id="programas">
  <div class="ini-dentro">
    <div class="ini-cabeza">
      <div>
        <p class="ini-rotulo">Programas</p>
        <h2>${modulos.length} programas. Un certificado por cada uno.</h2>
        <p class="ini-entrada">${temario.diplomados.map((d) => `${d.modulos.length} de ${esc(d.corto.toLowerCase())}`).join(' y ')}.
          Cada uno se cursa y se certifica por separado; completa los ocho de un área y te llevas
          además el diploma del diplomado.</p>
      </div>
      <a class="ini-mas" href="${SITIO}/programas/">Ver todos
        <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></a>
    </div>
    <ul class="ini-modulos">
      ${modulos.map((m) => `<li><a class="ini-mod" href="${SITIO}/programas/${m.apodo}.html" style="--c:${m.color}">
        <span class="material-symbols-outlined ini-mod-ico" aria-hidden="true">${esc(m.icono || 'school')}</span>
        <span class="ini-mod-area">${esc(m.dip.corto)} · ${String(m.orden).padStart(2, '0')}</span>
        <b>${esc(m.nombre)}</b>
        <span class="material-symbols-outlined ini-mod-ir" aria-hidden="true">arrow_outward</span>
      </a></li>`).join('')}
    </ul>
  </div>
</section>

${paises.length ? `<section class="ini-franja ini-mapas">
  <div class="ini-dentro ini-mapas-rejilla">
    <div>
      <p class="ini-rotulo">Dónde damos clase</p>
      <h2>Presencia en ${paises.length === 1 ? 'un país' : `${enLetra} países`}</h2>
      <p class="ini-entrada">Clases en vivo y en línea, que quedan grabadas: el mismo programa y el
        mismo certificado verificable, estés donde estés.</p>
    </div>
    <ul class="ini-paises">
      ${paises.map((c) => `<li class="ini-pais${c === 'VE' ? ' casa' : ''}">
        ${c === 'VE' ? '<span class="ini-pais-sede">Sede</span>' : ''}
        <svg viewBox="0 0 100 100" role="img" aria-label="Mapa de ${esc(paisNombre(c))}"><path d="${CONTORNOS[c]}"/></svg>
        <span class="ini-pais-nombre"><span aria-hidden="true">${paisBandera(c)}</span> ${esc(paisNombre(c))}</span>
      </li>`).join('')}
    </ul>
  </div>
</section>` : ''}

<section class="ini-franja">
  <div class="ini-dentro">
    <div class="ini-cabeza">
      <div>
        <p class="ini-rotulo">Cómo funciona</p>
        <h2>De la primera clase al diploma</h2>
      </div>
    </div>
    <ol class="ini-pasos">
      <li><span class="ini-paso-n">01</span><h3>Eliges un programa</h3>
        <p>O el diplomado entero: cada módulo se cursa y se certifica por separado.</p></li>
      <li><span class="ini-paso-n">02</span><h3>Clases en vivo</h3>
        <p>Y quedan grabadas en la plataforma, por si un día no puedes conectarte.</p></li>
      <li><span class="ini-paso-n">03</span><h3>Un certificado por módulo</h3>
        <p>Con código único y QR, a tu nombre, comprobable por cualquiera.</p></li>
      <li><span class="ini-paso-n">04</span><h3>El diploma del diplomado</h3>
        <p>Al completar los ocho módulos de un área, el título que los reúne.</p></li>
    </ol>
  </div>
</section>

<section class="ini-franja" id="verificar">
  <div class="ini-dentro ini-cert">
    <div class="ini-escaner" aria-hidden="true">
      <i class="esq a"></i><i class="esq b"></i><i class="esq c"></i><i class="esq d"></i>
      <span class="material-symbols-outlined ini-qr">qr_code_2</span>
      <span class="ini-linea"></span>
      <span class="ini-escaner-pie"><span class="material-symbols-outlined">check_circle</span>Comprobación al instante</span>
    </div>
    <div>
      <p class="ini-rotulo">Verificación</p>
      <h2>Un certificado que cualquiera puede comprobar</h2>
      <p class="ini-entrada">Quien lo reciba —una empresa que va a contratar, un cliente— escribe
        el código o la cédula y ve ahí mismo si es auténtico, a nombre de quién está y de qué es.
        Ya son ${esc(tc.certificados)} certificados registrados que se comprueban así.</p>
      <form class="ini-verificar" action="${SITIO}/plataforma/verificar.html" method="get">
        <label for="codigoPortada" class="ini-rotulo">Compruébalo ahora</label>
        <div class="ini-fila">
          <input type="search" id="codigoPortada" name="codigo" required
            placeholder="Código o cédula" aria-label="Código del certificado o cédula">
          <button class="ini-boton" type="submit">
            <span class="material-symbols-outlined" aria-hidden="true">verified</span>
            Verificar</button>
        </div>
        <p class="ini-nota">Sin crear cuenta. Con la cédula salen todos los títulos de esa persona.</p>
      </form>
      <ul class="ini-garantias">
        <li><span class="material-symbols-outlined" aria-hidden="true">qr_code_2</span>
          <span><b>Código único y QR</b>Se comprueba desde el móvil.</span></li>
        <li><span class="material-symbols-outlined" aria-hidden="true">badge</span>
          <span><b>A tu nombre</b>Con la cédula salen todos tus títulos.</span></li>
        <li><span class="material-symbols-outlined" aria-hidden="true">lock_open</span>
          <span><b>Sin crear cuenta</b>Quien lo comprueba no se registra.</span></li>
        <li><span class="material-symbols-outlined" aria-hidden="true">history</span>
          <span><b>No se pierde</b>Se vuelve a emitir con el mismo código.</span></li>
      </ul>
    </div>
  </div>
</section>

<section class="ini-franja">
  <div class="ini-dentro ini-dos">
    <div>
      <p class="ini-rotulo">Quiénes somos</p>
      <h2>Desde ${ESCUELA.fundada}, formando en marketing e inteligencia artificial</h2>
      <p class="ini-entrada">El CEM —Centro Educativo Multigeneracional— nació en ${ESCUELA.fundada}${paises.length > 1
        ? ` y hoy da clase en ${enLetra} países` : ''}, en línea y en vivo. Ha graduado a más de
        ${ESCUELA.graduados} alumnos, tiene asociaciones estratégicas en Estados Unidos y sus
        diplomas están certificados en ese país.</p>
      <a class="ini-mas" href="${SITIO}/plataforma/nosotros.html">Conoce al CEM
        <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></a>
    </div>
    <dl class="ini-ficha">
      <div><dt>Fundado</dt><dd>${ESCUELA.fundada}</dd></div>
      <div><dt>Graduados</dt><dd>Más de ${ESCUELA.graduados} alumnos</dd></div>
      <div><dt>Alianzas</dt><dd>${esc(ESCUELA.alianzas)}</dd></div>
      <div><dt>Diplomas</dt><dd>Certificados en Estados Unidos</dd></div>
      <div><dt>Presencia</dt><dd>${paises.length > 1 ? `${paises.length} países` : esc(ESCUELA.paisNombre)}</dd></div>
      <div><dt>Sede central</dt><dd>${esc(ESCUELA.ciudad)}, ${esc(ESCUELA.paisNombre)}</dd></div>
      <div><dt>Certificados</dt><dd>${esc(tc.certificados)} verificables en línea</dd></div>
    </dl>
  </div>
</section>

<section class="ini-franja" id="becas">
  <div class="ini-dentro ini-dos">
    <div>
      <p class="ini-rotulo">Becas</p>
      <h2>Ayuda a alguien a estudiar</h2>
      <p class="ini-entrada">Personas y asociaciones, muchas en Estados Unidos, aportan a un fondo
        de becas que paga el programa entero a quien quiere estudiar y no puede pagarlo. Cada dólar
        queda anotado, y a quien dona le contamos a quién ayudó.</p>
      <div class="ini-manos">
        <a class="ini-boton" href="${SITIO}/plataforma/becas.html">
          <span class="material-symbols-outlined" aria-hidden="true">volunteer_activism</span>
          Quiero donar</a>
        <a class="ini-boton ini-vidrio" href="${SITIO}/plataforma/solicitar-beca.html">
          <span class="material-symbols-outlined" aria-hidden="true">school</span>
          Quiero una beca</a>
      </div>
    </div>
    <ul class="ini-garantias">
      <li><span class="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
        <span><b>Becas completas</b>El fondo paga el programa entero: quien la recibe no paga nada.</span></li>
      <li><span class="material-symbols-outlined" aria-hidden="true">edit_note</span>
        <span><b>Se solicitan</b>Quien quiere estudiar cuenta por qué, y el equipo lee cada solicitud.</span></li>
      <li><span class="material-symbols-outlined" aria-hidden="true">receipt_long</span>
        <span><b>Cada dólar anotado</b>Cada aporte tiene su recibo y se sabe qué becas pagó.</span></li>
    </ul>
  </div>
</section>

<section class="ini-franja">
  <div class="ini-dentro ini-dos">
    <div>
      <p class="ini-rotulo">Dudas</p>
      <h2>Preguntas frecuentes</h2>
      <p class="ini-entrada">Lo que más se pregunta antes de inscribirse.</p>
      <a class="ini-mas" href="${SITIO}/preguntas-frecuentes.html">Ver todas las preguntas
        <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></a>
    </div>
    <div class="ini-preguntas">
      ${destacadas.map(([q, r]) => `<details>
        <summary>${esc(q)}<span class="material-symbols-outlined" aria-hidden="true">add</span></summary>
        <p>${r}</p>
      </details>`).join('')}
    </div>
  </div>
</section>

<section class="ini-cierre">
  <div class="ini-dentro">
    <div class="ini-cierre-panel">
      <div>
        <p class="ini-rotulo">Próxima convocatoria</p>
        <h2>${conv ? `Abre el ${esc(conv)}` : 'Te avisamos en cuanto abra'}</h2>
        <p class="ini-entrada">Déjanos tu correo y te escribimos con el temario, el precio y el
          horario. Sin más correos que ése.</p>
      </div>
      <form class="compra-avisame ini-avisame" data-diplomado="Próxima convocatoria (portada)">
        <label for="correoAviso" class="ini-rotulo">Tu correo</label>
        <div class="ini-fila">
          <input type="email" id="correoAviso" required placeholder="tu@correo.com" autocomplete="email">
          <button class="ini-boton" type="submit">Avísame
            <span class="material-symbols-outlined" aria-hidden="true">notifications</span></button>
        </div>
        <div class="compra-aviso" aria-live="polite"></div>
      </form>
    </div>
  </div>
</section>`;

  let html = pagina({ titulo, descripcion, url, cuerpo, jsonLd, profundidad: 0 });

  /* Lo propio de la portada: el globo y el «avísame». La versión, las
     letras y el botón los pone pagina() en todas. */
  html = html
    .replace('</body>', `<script type="module">
import('./plataforma/assets/globo.js?v=${VERSION_ASSETS}').then(function (m) {
  var c = document.querySelector('.ini-globo-lienzo');
  if (c) m.montarGlobo(c, { paises: (c.dataset.paises || '').split(',').filter(Boolean) });
}).catch(function () {});
</script>
<script>
(function () {
  var f = document.querySelector('.compra-avisame');
  if (!f) return;
  var aviso = f.querySelector('.compra-aviso');
  var di = function (clase, texto) {
    aviso.innerHTML = '<div class="nota ' + clase + '"></div>';
    aviso.firstChild.textContent = texto;
  };
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var campo = f.querySelector('input');
    var correo = campo.value.trim();
    if (!correo || correo.indexOf('@') < 1) { di('err', 'Escribe un correo para poder avisarte.'); return; }
    var boton = f.querySelector('button');
    boton.disabled = true;
    di('', 'Un momento…');
    fetch('${BASE}/rest/v1/rpc/cem_dejar_contacto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: '${CLAVE}',
                 Authorization: 'Bearer ${CLAVE}' },
      body: JSON.stringify({
        p_nombre: 'Avisar cuando abra', p_email: correo,
        p_interes: f.dataset.diplomado,
        p_mensaje: 'Pidió que le avisen cuando se abra la convocatoria.',
        p_origen: 'aviso-convocatoria'
      })
    }).then(function (r) {
      if (!r.ok) throw new Error('');
      f.reset();
      if (window.cemMedir) window.cemMedir('avisame', { programa: 'portada' });
      di('ok', 'Apuntado. Te escribimos en cuanto haya fecha.');
    }).catch(function () {
      di('err', 'No se pudo guardar. Inténtalo otra vez en un momento.');
    }).then(function () { boton.disabled = false; });
  });
})();
</script>
</body>`);

  /* La verificación de Search Console, si ya la hay. Va sólo aquí porque la
     propiedad que se verifica es la portada del dominio. */
  if (VERIFICACION_GOOGLE) {
    html = html.replace('</head>',
      `<meta name="google-site-verification" content="${esc(VERIFICACION_GOOGLE)}">\n</head>`);
  }

  /* El desvío de los tableros guardados, intacto. Va al final del <head> para
     que un `?p=` salga de aquí cuanto antes, y para que quien llegue sin él no
     note nada: no se ejecuta. */
  return html.replace('</head>', `
<script>
  (function () {
    var busca = location.search || '';
    if (/[?&]p=/.test(busca)) location.replace('proyectos.html' + busca);
  })();
</script>
</head>`);
}

function pagina404() {
  const url = `${SITIO}/404.html`;
  const jsonLd = { '@context': 'https://schema.org', '@graph': [escuelaJsonLd()] };
  const cuerpo = `
<main class="pub-main" style="max-width:640px">
  <h1>Esta página no existe</h1>
  <p class="entrada">Puede que el enlace esté viejo o que tenga una letra de más.
    Desde aquí se llega a lo de siempre.</p>
  <nav style="display:flex;flex-direction:column;gap:10px;margin-top:24px">
    <a class="caja" style="padding:14px;text-decoration:none" href="${SITIO}/">
      <b>Inicio</b><br><span class="tiny muted">Qué es el CEM y qué se estudia</span></a>
    <a class="caja" style="padding:14px;text-decoration:none" href="${SITIO}/programas/">
      <b>Programas</b><br><span class="tiny muted">Los dos diplomados y sus dieciséis módulos</span></a>
    <a class="caja" style="padding:14px;text-decoration:none" href="${SITIO}/plataforma/verificar.html">
      <b>Verificar un certificado</b><br><span class="tiny muted">Con el código o la cédula, sin cuenta</span></a>
    <a class="caja" style="padding:14px;text-decoration:none" href="${SITIO}/plataforma/index.html">
      <b>Entrar a la plataforma</b><br><span class="tiny muted">Si ya eres estudiante del CEM</span></a>
  </nav>
</main>`;
  /* `noindex` en el 404 y en ningún otro sitio: GitHub Pages sirve este archivo
     con código 404 de verdad, así que el buscador ya sabe que no debe
     indexarlo; la etiqueta es el cinturón por si alguien lo abre directo. */
  return pagina({ titulo: `Página no encontrada | ${ESCUELA.nombre}`,
    descripcion: 'La página que buscas no existe. Desde aquí se llega al inicio, '
      + 'a los programas y a la verificación de certificados.',
    url, cuerpo, jsonLd, profundidad: 0 })
    .replace('<meta name="robots" content="index, follow',
             '<meta name="robots" content="noindex, follow');
}

// ── sitemap y robots ──────────────────────────────────────────────────────

function sitemap(cursos, temario) {
  /* `plataforma/inicio.html` ya NO encabeza el mapa: ahora la portada es «/»
     —la dirección corta, la que se teclea y la que enlaza todo el mundo— y la
     otra apunta aquí con su canonical. Poner las dos con prioridad alta sería
     pedirle a Google que elija entre dos copias de lo mismo.

     `catalogo.html` y `curso.html` tampoco: son la misma información pintada
     con JavaScript, y ya llevan su noindex y su canonical. */
  const fijas = [
    ['/', '1.0', 'weekly'],
    ['/programas/', '0.9', 'weekly'],
    ['/preguntas-frecuentes.html', '0.7', 'monthly'],
    ['/contacto.html', '0.7', 'monthly'],
    ['/plataforma/verificar.html', '0.7', 'monthly'],
    ['/plataforma/nosotros.html', '0.6', 'monthly'],
    ['/plataforma/servicios.html', '0.5', 'monthly'],
    /* Las becas: la página de donar, que se comparte con quien quiere ayudar, y
       la de solicitar, que es a la que llegan las campañas de redes. La de
       activar una beca (beca.html) no: lleva la llave en la dirección. */
    ['/plataforma/becas.html', '0.7', 'monthly'],
    ['/plataforma/solicitar-beca.html', '0.6', 'monthly'],
  ];
  /* `plataforma/inicio.html` NO va en el mapa, y es a propósito: cede su
     canonical a «/». Ofrecerle a Google una dirección y decirle en la propia
     página «la buena es otra» son dos señales que se contradicen, y cuando se
     contradicen decide él. */
  const entrada = (ruta, prio, cada, fecha) => `  <url>
    <loc>${SITIO}${ruta}</loc>
    <lastmod>${fecha || HOY}</lastmod>
    <changefreq>${cada}</changefreq>
    <priority>${prio}</priority>
  </url>`;

  const modulos = temario.diplomados.flatMap((d) => d.modulos);
  const todas = [
    ...fijas.map(([r, p, c]) => entrada(r, p, c)),
    /* Los diplomados por encima de sus módulos: son la página que se quiere
       que salga cuando alguien busca «diplomado en marketing digital». */
    ...temario.diplomados.map((d) => entrada(`/programas/${d.apodo}.html`, '0.9', 'weekly')),
    ...modulos.map((m) => entrada(`/programas/${m.apodo}.html`, '0.7', 'monthly')),
    ...cursos.map((c) => entrada(`/programas/${c.apodo}.html`, '0.8', 'weekly',
      String(c.updated_at || c.created_at || '').slice(0, 10) || HOY)),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generado por herramientas/generar-seo.mjs. No se edita a mano: se
     regenera cada día y se perdería lo escrito. -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${todas.join('\n')}
</urlset>
`;
}

const robots = () => `# ${ESCUELA.nombre} — ${SITIO}

User-agent: *
Allow: /

# Las pantallas privadas no tienen nada que buscar y además rebotan a quien no
# ha entrado: dejarlas abiertas gasta el presupuesto de rastreo en 404 lógicos.
Disallow: /plataforma/admin/
Disallow: /plataforma/docente/
Disallow: /plataforma/estudiante/
Disallow: /plataforma/cambiar-clave.html
Disallow: /plataforma/nueva-clave.html
Disallow: /plataforma/invitacion.html
Disallow: /plataforma/beca.html
Disallow: /plataforma/confirmar.html

# catalogo.html y curso.html NO se bloquean aquí, y es a propósito.
# ─────────────────────────────────────────────────────────────────────────────
# Enseñan lo mismo que /programas/ pero pintado con JavaScript, así que no
# deben competir con ellas. Eso ya se resuelve DENTRO de cada página: el
# catálogo lleva un canonical hacia /programas/ y la ficha lleva noindex.
#
# Bloquearlas además sería contraproducente: una página que no se puede
# rastrear tampoco se puede leer, así que el buscador nunca vería ni el
# canonical ni el noindex — y acabaría indexándolas a ciegas, sólo por los
# enlaces que apuntan a ellas. Prohibir y etiquetar son excluyentes.

# Restos de cuando esto era un repositorio de herramientas sueltas.
Disallow: /proyectos.html
Disallow: /admin.html

Sitemap: ${SITIO}/sitemap.xml
`;

// ── el trabajo ────────────────────────────────────────────────────────────

async function main() {
  console.log('Leyendo el temario y los programas publicados…');
  const temario = await traerTemario();
  /* Va colgada del temario y no como parámetro aparte para no cambiar la
     firma de las seis funciones que pintan páginas: todas reciben ya el
     temario. Null cuando no hay fecha o ya pasó — lo decide la base. */
  temario.convocatoria = await traerConvocatoria();
  temario.convocatorias = await traerConvocatorias(temario.diplomados.map((d) => d.apodo));
  temario.paises = await traerPaises();
  const [cursosCrudos, modulos, lecciones, cohortes] = await Promise.all([
    traer('cem_courses?select=*&estado=eq.publicado&order=destacado.desc,nombre.asc'),
    traer('cem_modules?select=id,course_id,titulo,descripcion,orden'),
    traer('cem_lessons?select=id,module_id,titulo,orden'),
    traer('cem_cohorts?select=course_id,fecha_inicio,estado'),
  ]);

  /* Aquí NO se sale antes de tiempo cuando no hay ninguno publicado.
     ─────────────────────────────────────────────────────────────────────────
     Eso hacía antes, y era justo al revés de lo que hace falta: el día que se
     despublica el último programa es el día en que MÁS importa pasar por aquí,
     porque hay que borrar su página. Al plantarse, la página vieja se quedaba
     publicada en el sitio —con su precio, su botón de inscribirse y su sitio
     en el mapa que lee Google— anunciando algo que ya no se vende.

     Con la lista vacía el resto del guion funciona: no escribe ninguna página
     de programa, deja el catálogo diciendo que ahora mismo no hay ninguno, y
     el mapa se queda con las cuatro direcciones fijas. */
  if (!cursosCrudos.length) {
    console.log('\nNo hay ningún programa publicado. Se limpia lo que quedaba de la vez');
    console.log('anterior para que no siga anunciándose algo que ya no se ofrece.\n');
  }

  /* Dos programas con el mismo nombre darían el mismo archivo y uno pisaría al
     otro en silencio. Se le pega el código —y si tampoco lo hay, un número—
     sólo a partir del segundo, para que el primero conserve su dirección
     limpia y no se rompan los enlaces ya compartidos. */
  const usados = new Set();
  const cursos = cursosCrudos.map((c, i) => {
    let a = apodo(c.nombre);
    if (usados.has(a)) a = `${a}-${apodo(c.codigo) || i + 1}`;
    while (usados.has(a)) a = `${a}-${i + 1}`;
    usados.add(a);
    return { ...c, apodo: a };
  });

  const dir = join(RAIZ, 'programas');
  await mkdir(dir, { recursive: true });

  /* Se borran las páginas de la vez anterior. Un programa que se despublica
     tiene que desaparecer del sitio, no quedarse colgando con su precio viejo
     y su botón de inscribirse. */
  if (existsSync(dir)) {
    for (const f of await readdir(dir)) {
      if (f.endsWith('.html')) await rm(join(dir, f));
    }
  }

  /* El temario primero: es el contenido que de verdad tiene la escuela, y el
     que hace que este sitio tenga algo que posicionar. */
  for (const d of temario.diplomados) {
    await writeFile(join(dir, `${d.apodo}.html`), paginaDelDiplomado(d, temario), 'utf8');
    console.log(`  ✓ /programas/${d.apodo}.html`);
    for (const m of d.modulos) {
      await writeFile(join(dir, `${m.apodo}.html`), paginaDelModulo(m, d, temario), 'utf8');
      console.log(`  ✓ /programas/${m.apodo}.html`);
    }
  }

  for (const c of cursos) {
    await writeFile(join(dir, `${c.apodo}.html`),
      paginaDelPrograma(c, modulos, lecciones, cohortes), 'utf8');
    console.log(`  ✓ /programas/${c.apodo}.html`);
  }

  await writeFile(join(dir, 'index.html'), paginaDelCatalogo(cursos, temario), 'utf8');
  console.log('  ✓ /programas/index.html');

  await writeFile(join(RAIZ, 'index.html'), paginaDeInicio(temario), 'utf8');
  console.log('  ✓ / (la portada del dominio)');
  await writeFile(join(RAIZ, 'preguntas-frecuentes.html'), paginaDePreguntas(temario), 'utf8');
  console.log('  ✓ /preguntas-frecuentes.html');
  await writeFile(join(RAIZ, 'contacto.html'), paginaDeContacto(temario), 'utf8');
  console.log('  ✓ /contacto.html');
  await writeFile(join(RAIZ, '404.html'), pagina404(), 'utf8');
  console.log('  ✓ /404.html');

  await writeFile(join(RAIZ, 'sitemap.xml'), sitemap(cursos, temario), 'utf8');
  await writeFile(join(RAIZ, 'robots.txt'), robots(), 'utf8');
  console.log('  ✓ /sitemap.xml\n  ✓ /robots.txt');

  await sincronizarEscuelaEn('plataforma/inicio.html');

  const nModulos = temario.diplomados.reduce((a, d) => a + d.modulos.length, 0);
  const enElMapa = 8 + temario.diplomados.length + nModulos + cursos.length;
  console.log(`\n${temario.diplomados.length} diplomado(s) y ${nModulos} módulo(s) con página`
    + ` propia, más ${cursos.length} programa(s) del catálogo.`);
  console.log(`${enElMapa} direcciones en el sitemap (antes eran 4).`);
}

/** La escuela, dicha igual en una pantalla escrita a mano.
 *  ───────────────────────────────────────────────────────────────────────────
 *  Esta herramienta escribe páginas enteras; ésta es la única excepción, y va
 *  acotada a UN bloque por un motivo concreto.
 *
 *  `plataforma/inicio.html` llevaba su propia copia de la escuela en datos
 *  estructurados, escrita a mano hace meses, y había divergido de la buena:
 *  decía que atiende «Latinoamérica y España» cuando el resto del sitio dice
 *  Caracas y Venezuela, no traía región, y su `SearchAction` apuntaba al
 *  catálogo mientras la portada apunta al verificador. Las dos con el MISMO
 *  `@id`. Google resuelve el `@id` de forma global: dos nodos que se
 *  contradicen no es que valga uno, es que no se cree ninguno del todo.
 *
 *  Arreglarlo a mano lo habría dejado bien un día y roto al siguiente cambio,
 *  que es exactamente lo que ya pasó. Así que se sincroniza: se reemplaza sólo
 *  el bloque de datos estructurados, y todo lo demás de la pantalla —que es
 *  escrita a mano y sigue siéndolo— se deja intacto. */
async function sincronizarEscuelaEn(ruta) {
  const donde = join(RAIZ, ruta);
  const antes = await readFile(donde, 'utf8');
  const bloque = /<script type="application\/ld\+json">[\s\S]*?<\/script>/;
  if (!bloque.test(antes)) {
    console.log(`  · ${ruta} no tiene bloque de datos estructurados; no se toca`);
    return;
  }
  /* El mismo `WebSite` que la portada, no otro: comparten `@id`. */
  const nuevo = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [escuelaJsonLd(), sitioJsonLd()],
  });
  const t = antes.replace(bloque, `<script type="application/ld+json">${nuevo}</script>`);
  if (t === antes) { console.log(`  = ${ruta} ya decía lo mismo`); return; }
  await writeFile(donde, t, 'utf8');
  console.log(`  ✓ ${ruta} (sólo su bloque de datos estructurados)`);
}

main().catch((e) => { console.error('\n✗', e.message, '\n'); process.exit(1); });
