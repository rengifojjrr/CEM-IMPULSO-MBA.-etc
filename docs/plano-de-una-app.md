# Plano de una app

Las piezas de una app web completa, qué se hace en cada herramienta y cómo se
conectan. Sirve para cursos, tiendas, reservas, membresías o lo que sea.

Precios aproximados a diciembre de 2026: confírmalos antes de contratar. Los
nombres (GoDaddy, Groq, ManyChat…) son ejemplos: cualquier servicio equivalente
encaja en el mismo sitio del plano.

**La regla de oro:** el navegador nunca habla con Stripe, Resend ni la IA, y no
ve ninguna clave. Pide a Supabase, y Supabase habla con ellos.

## El plano

```mermaid
flowchart LR
  subgraph Quien usa
    WEB[Navegador<br/>web y teléfono]
    WA[WhatsApp]
    RED[Redes sociales]
  end
  DOM[GoDaddy<br/>dominio y DNS]
  PAGES[GitHub Pages<br/>sirve la web]
  GH[GitHub + Actions<br/>revisa y publica]
  MED[GA4 · píxel de Meta]
  META[API de WhatsApp<br/>de Meta]
  MC[ManyChat]
  subgraph SB[Supabase]
    AUTH[Auth<br/>cuentas]
    PG[(Postgres<br/>datos y reglas)]
    ST[Storage<br/>archivos privados]
    EF[Edge Functions<br/>tu servidor]
    CRON[pg_cron<br/>tareas con reloj]
    NET[pg_net<br/>llama hacia fuera]
  end
  STR[Stripe<br/>cobros]
  RES[Resend<br/>correos]
  IA[IA<br/>Groq · Claude · OpenAI]
  YT[YouTube · Meet]

  WEB -- dirección --> DOM -- DNS --> PAGES
  GH -- publica la web --> PAGES
  GH -- sube las funciones --> EF
  WEB -- mide --> MED
  WEB -- datos y sesión --> SB
  WA -- mensajes --> META -- webhook --> EF
  RED -- palabra --> MC -- el contacto --> EF
  EF <-- cobro / aviso firmado --> STR
  NET -- correos en cola --> RES
  EF <-- pregunta / respuesta --> IA
  EF -- sube videos --> YT
```

## Qué se hace en cada herramienta

### GoDaddy — el dominio (o cualquier registrador) · ≈ 20 US$ al año
- Comprar el dominio.
- DNS: 4 registros **A** en `@` hacia GitHub Pages (`185.199.108.153`, `.109.153`, `.110.153`, `.111.153`) y un **CNAME** `www` hacia `tuusuario.github.io`.
- Los registros que pide Resend (SPF, DKIM, DMARC), para que los correos no caigan en spam.
- El TXT de Google Search Console.
- Borrar el registro «Parked» y cualquier redirección de GoDaddy.

### GitHub — donde vive todo el código · gratis en repositorio público
- El repositorio: la web, las funciones del servidor y las migraciones de la base.
- Actions que revisan antes de publicar y fallan si algo se rompe.
- Una Action que sube sola las Edge Functions a Supabase en cada cambio.
- Una Action nocturna que regenera las páginas para Google.
- Los tokens de Actions van en sus Secrets, nunca en el código.

### GitHub Pages — sirve la web · gratis
- Settings → Pages: publicar desde la rama `main`, carpeta raíz.
- «Custom domain» con tu dominio: crea el archivo `CNAME` en la raíz.
- Marcar «Enforce HTTPS» cuando el certificado esté listo.
- Las páginas que Google debe leer se generan antes como HTML, con `sitemap.xml` y `robots.txt`.

### Supabase — la base, las cuentas y el servidor · gratis al empezar, Pro 25 US$/mes
- **Postgres:** las tablas, como migraciones. RLS encendida, cero políticas y todo por funciones `SECURITY DEFINER` que miran quién pide (`auth.uid()`).
- **Auth:** cuentas y contraseñas. Site URL y Redirect URLs con tu dominio; SMTP de Resend para sus correos.
- **Storage:** buckets privados para comprobantes, documentos y fotos.
- **Edge Functions:** lo que no puede hacer el navegador (cobrar, recibir avisos, hablar con la IA, importar).
- **Secrets** para las claves, **pg_cron** para lo que va con reloj y **pg_net** para llamar hacia fuera. En la web sólo va la clave publicable.

### Stripe — cobrar · 2,9 % + 0,30 US$ por tarjeta, ACH 0,8 %
- Productos y precios, en una sola moneda (apagar «Adaptive Pricing» si no se quieren otras).
- El Checkout lo abre una Edge Function, que pone el importe: nunca el navegador.
- Un webhook hacia otra Edge Function, con su secreto de firma.
- Tarjeta, ACH, suscripciones mensuales. Primero en modo de prueba, luego en real.

### Resend — enviar correos · gratis hasta 3.000 al mes, luego 20 US$/mes
- Verificar el dominio con los registros DNS que da (se ponen en GoDaddy).
- La API key, en los Secrets de Supabase.
- La base deja cada correo en una cola; pg_cron y pg_net la vacían cada minuto, con reintentos.
- Usarlo también como SMTP de Supabase Auth: así todo sale del mismo dominio.

### IA: Groq, Claude u OpenAI — el asistente · gratis con límites, luego por uso
- La API key y el nombre del modelo, en Secrets: se cambian sin tocar código.
- Una Edge Function arma la conversación y llama al modelo.
- Si alguien pide una persona, la función avisa al equipo de verdad.

### WhatsApp (API de Meta) — hablar por WhatsApp · por conversación
- Dar de alta el número en Meta for Developers.
- El webhook apunta a una Edge Function; el token, en Secrets.
- Alternativa no oficial: un puente con Baileys en Fly.io, que usa el número de siempre con un QR. Es más simple, pero puede ser bloqueado.

### ManyChat — de las redes al contacto · gratis básico, Pro ≈ 15 US$/mes
- Un flujo: alguien comenta una palabra y recibe un mensaje privado con un enlace.
- El enlace lleva a una Edge Function que guarda el contacto y entrega lo prometido.

### GA4 y píxel de Meta — medir visitas y anuncios · gratis
- Los identificadores, en una tabla de configuración: no en el código.
- Un script pequeño los lee y monta las etiquetas en todas las páginas.

### Search Console y Bing — aparecer en buscadores · gratis
- Propiedad de tipo «Dominio», verificada con un TXT en GoDaddy.
- Enviar `sitemap.xml` y pedir que indexen la portada.
- Bing Webmaster Tools importa todo desde Search Console.

### YouTube y Google Meet — videos y clases en vivo · gratis
- Videos no listados; se pueden subir desde la app con OAuth.
- Se insertan con `youtube-nocookie`.
- Un enlace de Meet por clase (el gratuito corta las reuniones en grupo a los 60 min).

### Fly.io — un proceso siempre encendido · pocos US$ al mes
- Sólo si hace falta algo que no cabe en una función: un bot o un puente.
- No guarda claves de la base: sólo pasa mensajes a una Edge Function.

### Librerías del navegador — PDF, QR y Excel sin servidor · gratis
- jsPDF y JSZip: PDF, o muchos en un `.zip`.
- qrcode-generator: códigos QR.
- SheetJS: leer y escribir Excel. pdf.js: ver PDF.
- Se cargan desde jsDelivr con versión fija.

### Claude Code, Playwright y Deno — construir y probar
- Claude Code escribe el código y sigue las reglas del repositorio (un `CLAUDE.md`).
- Playwright prueba las pantallas; Deno, las funciones.
- Con la base y Stripe simulados, para probar sin tocar datos reales.

## En qué orden se monta

Cada paso necesita el anterior: sin dominio no se verifica Resend, y sin
Supabase no hay dónde guardar las claves.

1. **Repositorio y Pages:** el código en GitHub, publicando desde `main`.
2. **Dominio y DNS:** comprarlo, apuntarlo a GitHub Pages y activar HTTPS.
3. **Proyecto de Supabase:** y las URLs de Auth con tu dominio.
4. **Tablas y reglas:** migraciones, RLS y las funciones de la base.
5. **Resend:** dominio verificado, clave en Secrets y SMTP de Auth.
6. **Stripe:** claves, webhook y una compra de prueba.
7. **IA y WhatsApp:** claves en Secrets y el webhook de Meta.
8. **SEO y medición:** sitemap, Search Console, GA4 y píxel.
9. **Probar y comprobar:** pruebas, publicar y mirar en vivo con `curl`.

## Cómo viajan las cosas

| Recorrido | Camino |
|---|---|
| **Un pago** | navegador → Edge Function (pone el importe) → Stripe Checkout → aviso firmado → webhook → la base → recibo por correo. Lo que da el pago por hecho es el aviso firmado, no la página de «gracias». |
| **Un correo** | la base → cola → pg_cron + pg_net, cada minuto → Resend → buzón. Si Resend falla, el correo sigue en la cola y se reintenta. |
| **Un mensaje al asistente** | WhatsApp → API de Meta → webhook → Edge Function → IA → respuesta. La función guarda el hilo y, si piden una persona, avisa al equipo. |
| **Publicar un cambio** | Claude Code → rama → revisiones → `main` → Actions → Pages y funciones → comprobar con `curl`. Los cambios a la base van como migración. |

## Seis reglas para cualquier app

1. El navegador nunca habla con Stripe: pide el cobro a una función del servidor, que pone el importe.
2. Los avisos de fuera llegan firmados. Sin firma válida no se toca nada.
3. RLS encendida y cero políticas: todo pasa por funciones que miran quién pide (`auth.uid()`).
4. Ninguna clave secreta en el repositorio: viven en los Secrets de Supabase. La publicable sí puede ir.
5. Los correos salen de una cola: si el proveedor falla, se reintenta solo.
6. Publicar es comprobar: revisiones antes, y mirar en vivo después.
