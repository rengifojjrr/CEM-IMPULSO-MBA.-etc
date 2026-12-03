# Prompt portátil · Dominio propio y SEO

Para pegarle a **otro proyecto**. Copia todo lo que hay entre las líneas
`─────` y pégalo tal cual en un chat nuevo. Ese chat te pregunta lo que le
falte, te da el paso a paso del dominio y deja hecho el SEO en el código.

Lo que pide es lo que tiene escuelacem.com, comprobado contra el repositorio y
contra el DNS del dominio el 3 de diciembre de 2026:

| Pieza | Cómo está aquí |
|---|---|
| Alojamiento | GitHub Pages, rama `main`, carpeta raíz |
| `CNAME` en la raíz | `escuelacem.com` |
| Dominio | comprado en GoDaddy (DNS en `domaincontrol.com`) |
| DNS | 4 registros A en `@` → `185.199.108.153` … `185.199.111.153`; CNAME `www` → `rengifojjrr.github.io` |
| HTTPS | forzado; `http://` y `www.` redirigen con 301 a `https://escuelacem.com/` |
| Login | Site URL y Redirect URLs de Supabase en el dominio (ver `correo-y-registro.md`) |
| SEO | `herramientas/generar-seo.mjs` (páginas armadas, sitemap, robots, 404), `herramientas/revisar-seo.mjs` (8 comprobaciones) y la tarea diaria `paginas-para-google.yml` |

**Lo que falta aquí:** Google Search Console no está verificado.
`VERIFICACION_GOOGLE` está vacío en `generar-seo.mjs` y el dominio no tiene
registro TXT. Hace falta el código que da Search Console.

---

─────────────────────────────────────────────────────────────────────────────

Quiero publicar mi proyecto web en un dominio propio y dejar hecho el SEO, todo de una vez. Háblame en español y explícame como si no supiera nada de técnica.

ANTES DE EMPEZAR, mira mi proyecto y pregúntame solo lo que no puedas averiguar tú:
1. ¿Qué es la web? (negocio, servicios, tienda, cursos…), ¿en qué país y para qué público?, ¿en qué idioma(s)?
2. ¿Dónde está alojada o dónde quiero alojarla? Si es una web estática y está en GitHub, propón GitHub Pages, que es gratis. Si usa un framework con servidor (Next.js, etc.), dime qué alojamiento conviene.
3. ¿Ya compré el dominio? ¿Dónde? (GoDaddy, Namecheap, Hostinger, Cloudflare…). Si no lo he comprado, dime dónde y qué buscar.
4. ¿La web tiene login (Supabase, Firebase, Auth0…)? Si lo tiene, las direcciones permitidas hay que cambiarlas al dominio nuevo.

PARTE 1 · EL DOMINIO (dame el paso a paso, yo lo hago; tú haces lo que sea código)
Lo que ya me funcionó en otro proyecto (GitHub Pages + GoDaddy). Úsalo como base y adáptalo si mi caso es distinto:
- En GitHub: Settings → Pages → Source: rama main, carpeta raíz. En «Custom domain» escribir el dominio sin www. Eso crea un archivo CNAME en la raíz del repositorio con el dominio dentro. Tú asegúrate de que exista y de que nadie lo borre.
- En el proveedor del dominio (DNS):
  · 4 registros A en «@»: 185.199.108.153, 185.199.109.153, 185.199.110.153 y 185.199.111.153.
  · (Opcional) 4 registros AAAA en «@»: 2606:50c0:8000::153, 2606:50c0:8001::153, 2606:50c0:8002::153 y 2606:50c0:8003::153.
  · 1 registro CNAME en «www» que apunte a MIUSUARIO.github.io (sin el nombre del repositorio).
  · Borrar el registro A de «Parked» que trae el proveedor y cualquier «Forwarding» o redirección suya: chocan con los de GitHub.
- Esperar a que se propague: de minutos a pocas horas. Tú compruébalo con «dig» o con https://dns.google/resolve?name=MIDOMINIO&type=A.
- Cuando GitHub diga que el certificado está listo, marcar «Enforce HTTPS».
- Verificar el dominio en GitHub (Settings de mi cuenta → Pages → Add a domain, con un registro TXT). Así nadie más puede usarlo en su GitHub.
- Si hay login: cambiar Site URL y Redirect URLs al dominio nuevo, y probar un registro real con un correo de verdad. Cuando falla, falla en silencio.
- Comprobar que está publicado pidiendo la página con curl y buscando un texto que deba estar. No te fíes del estado de GitHub Actions: a veces marca «queued» durante horas aunque ya se haya publicado.
- Al final, http://, https://, con www y sin www deben acabar todos en https://MIDOMINIO/ con una sola redirección 301. Compruébalo con curl -I.

PARTE 2 · EL SEO (esto lo haces tú en el código, completo)
1. Que Google pueda leer el contenido. Si las páginas las pinta JavaScript (React, datos traídos de una base, etc.), Google ve una página casi vacía. Escribe un script que genere ANTES páginas HTML con el texto dentro, una por cada cosa importante (producto, servicio, curso…), con direcciones legibles (/servicios/nombre-del-servicio.html, no ?id=123). Si los datos vienen de una base, que una GitHub Action diaria vuelva a generarlas y las publique sola.
2. En cada página indexable:
   · <title> único, de 60 caracteres como máximo, y con la marca al final;
   · <meta description> única, de 160 caracteres como máximo;
   · un solo <h1>;
   · <link rel="canonical"> apuntando a su propia dirección absoluta;
   · lang en <html>, y hreflang si hay más de un idioma;
   · Open Graph y Twitter Card con una imagen ABSOLUTA de 1200×630 (es la tarjeta de WhatsApp y de redes);
   · viewport y meta robots «index, follow, max-image-preview:large».
3. Datos estructurados JSON-LD, según lo que sea la web: Organization o LocalBusiness (con logo, dirección y redes), WebSite, BreadcrumbList, y lo que toque (Product, Service, Course, Event, FAQPage, Article…). Valídalos con https://search.google.com/test/rich-results.
4. sitemap.xml con todas las páginas indexables y su lastmod. robots.txt que bloquee solo lo privado (paneles, login) y que termine con «Sitemap: https://MIDOMINIO/sitemap.xml».
   · Ojo: una página duplicada NO se bloquea en robots.txt. Se marca con noindex o con canonical. Si se bloquea, Google no puede leer la etiqueta.
5. Iconos: favicon.ico de verdad en la raíz, más favicon.svg, PNG de 96 px, apple-touch-icon de 180 px y site.webmanifest. Sin el .ico, Google enseña un cuadrito con la inicial.
6. Una página 404.html útil, con enlaces a lo importante.
7. Velocidad: imágenes en WebP con width/height y loading="lazy" (menos la primera), las fuentes con display=swap y nada de scripts que bloqueen. Mídelo con https://pagespeed.web.dev en móvil.
8. Un script de comprobación que falle si algo de lo anterior se rompe:
   · un h1 por página;
   · títulos y descripciones únicos y con la longitud correcta;
   · canonical a sí misma;
   · JSON-LD válido;
   · que cada dirección del sitemap exista y que cada página esté en el sitemap;
   · que exista el favicon.ico;
   · que no haya un noindex puesto por descuido.
   Que corra antes de cada publicación.
9. Si los archivos son generados, ponles un comentario: «No se edita a mano: se regenera».

PARTE 3 · DESPUÉS DE PUBLICAR (dame el paso a paso, lo hago yo)
- Google Search Console: crear una propiedad de tipo «Dominio» y verificarla con un registro TXT en el DNS. Después, enviar sitemap.xml e inspeccionar la portada para pedir que la indexen.
- Bing Webmaster Tools: importar el sitio desde Search Console (un clic).
- Si es un negocio local: Google Business Profile, con el mismo nombre, dirección y teléfono que en la web.
- Analítica, si no la tengo: Google Analytics 4, o algo más simple y respetuoso, como Plausible o Cloudflare Web Analytics.

REGLAS
- Si el repositorio es público, nada secreto entra en él: ni claves de API, ni contraseñas, ni correos personales. Los códigos de verificación de Google o Bing NO son secretos y pueden ir en el HTML.
- No me pidas permiso para cada cosa pequeña: hazlo, y al final dime qué cambiaste y qué tengo que hacer yo.
- Antes de decir «listo», compruébalo en vivo con curl y dime lo que viste.
- Termina con una lista corta: qué está hecho, qué me toca a mí (con el enlace exacto de cada panel) y cuánto tarda Google en empezar a mostrar la web (días o semanas, no horas).

─────────────────────────────────────────────────────────────────────────────
