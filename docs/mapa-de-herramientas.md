# Mapa de la plataforma: qué herramienta hace cada cosa

Cómo funciona escuelacem.com por dentro y qué servicio usa cada paso, para
entenderla y para copiar el mismo juego de piezas en la próxima app.

Sacado del código y de la configuración reales el 3 de diciembre de 2026: las
funciones de `supabase/functions/`, las tareas de `pg_cron` de las migraciones,
los flujos de `.github/workflows/` y las librerías que cargan las pantallas. Hay
una versión dibujada en claude.ai (la tiene el dueño).

## El mapa

Todo pasa por Supabase. El navegador nunca habla con Stripe ni con Resend, y no
ve ninguna clave.

```mermaid
flowchart LR
  subgraph Personas
    WEB[Navegador<br/>web y teléfono]
    WA[WhatsApp<br/>el número del CEM]
    RED[Instagram · TikTok]
  end
  PAGES[escuelacem.com<br/>GitHub Pages · GoDaddy]
  MED[GA4 · píxel de Meta]
  PUE[Puente<br/>Fly.io · Baileys]
  MC[ManyChat]
  subgraph SB[Supabase]
    AUTH[Auth<br/>cuentas]
    PG[(Postgres<br/>datos y reglas)]
    ST[Storage<br/>archivos]
    EF[Edge Functions<br/>14, en Deno]
    CRON[pg_cron<br/>14 tareas]
    NET[pg_net<br/>llama hacia fuera]
  end
  STR[Stripe<br/>tarjeta y ACH]
  BAN[Bancaribe<br/>pagos móviles]
  BCV[BCV<br/>tasa del día]
  GROQ[Groq<br/>IA del asistente]
  RES[Resend<br/>correos]
  YT[YouTube · Meet]

  WEB -- abre las páginas --> PAGES
  WEB -- mide --> MED
  WEB -- datos y sesión --> SB
  WA -- mensajes --> PUE -- cem-whatsapp --> EF
  RED -- palabra clave --> MC -- cem-recurso --> EF
  EF <-- cobro / aviso firmado --> STR
  BAN -- aviso de pago --> EF
  NET -- pide la tasa 2 veces al día --> BCV
  EF <-- pregunta / respuesta --> GROQ
  NET -- correos en cola --> RES
  EF -- sube videos --> YT
```

## El viaje de un estudiante

| Paso | Qué pasa | Herramientas |
|---|---|---|
| **1. Llegar** | Encuentra el CEM en Google, en redes o por un anuncio. | GitHub Pages + GoDaddy (sirven el sitio) · `herramientas/generar-seo.mjs` (páginas, sitemap y datos para Google, cada noche) · ManyChat → `cem-recurso` (comentario → enlace → contacto guardado) · GA4 y píxel de Meta (`plataforma/assets/medir.js`; los códigos salen de Configuración) |
| **2. Conversar** | Cemi en la web y Verónica en WhatsApp. Si alguien pide una persona, se avisa al equipo. | `cem-asistente` · `cem-whatsapp` · Groq (modelos gpt-oss, en un secreto: se cambian sin tocar código) · puente en Fly.io con Baileys (`puente-whatsapp/`, el número de siempre con un QR) o la API de WhatsApp de Meta |
| **3. Inscribirse y pagar** | Con cuenta o sin ella. Con tarjeta el curso se abre solo; con pago móvil lo confirma el banco o el equipo. | Supabase Auth · `cem-comprar` (crea la cuenta al pagar) · `cem-stripe-checkout` → Stripe Checkout → `cem-stripe-webhook` · Storage `cem-comprobantes` · `cem-bancaribe-notificacion` · tasa del BCV (pg_cron + pg_net) |
| **4. Estudiar** | Clases en vivo, videos, asistencia, notas y cuotas. | Google Meet (un enlace por sesión) · YouTube (`cem-youtube-*`, subida con OAuth; se ve con youtube-nocookie) · pg_cron (recordar clases, revisar cuotas) · Resend |
| **5. Certificar** | Diplomas por lote desde Excel, en PDF con QR, y una página pública para comprobarlos. | SheetJS (Excel) · lienzo del navegador + jsPDF · JSZip · qrcode-generator · `certificados/verificar.html` · pg_cron (certificados al día) |

## Lo que corre por detrás

| Flujo | Camino |
|---|---|
| **Un correo** | la base lo deja en `cem_correo_cola` → pg_cron, cada minuto → pg_net → API de Resend → buzón. Si Resend falla, sigue en la cola y se reintenta. Los de cuenta (confirmar, cambiar contraseña) los manda Supabase Auth, aparte. Ver `correo-y-registro.md`. |
| **Una donación** | `becas.html` → `cem-donar` → Stripe Checkout → `cem-stripe-webhook` → recibo (`plataforma/recibo.html`) + correo. Una vez o cada mes, con tarjeta o ACH. |
| **El equipo** | Excel → `cem-importar-estudiantes` → cuentas, inscripción y cuotas. pg_cron manda el resumen semanal, el informe del mes y las alertas. |
| **Publicar un cambio** | rama → `herramientas/revisar.mjs` + `revisar-seo.mjs` → `main` → GitHub Pages (la web) y `desplegar-funciones.yml` (las funciones) → comprobar en vivo con `curl`. Cada noche `paginas-para-google.yml` regenera las páginas para Google. Los cambios a la base van como migración en `supabase/migrations/`. |

## El reloj: las 14 tareas de pg_cron

Horas de Caracas (UTC − 4).

| Cuándo | Tarea |
|---|---|
| cada minuto | empujar y recoger correos · recoger la tasa del BCV · sincronizar con Stripe |
| cada 10 min | vigilar el puente de WhatsApp |
| cada 15 min | recordar las clases |
| cada hora | rescatar compras a medio cerrar |
| 7:00 | revisar cuotas vencidas |
| 7:15 y 19:15 | pedir la tasa del BCV |
| 7:30 | alertas para dirección |
| 7:40 | certificados al día |
| 9:00 | recordar contactos pendientes |
| lunes 8:00 | resumen semanal |
| día 1, 4:00 | informe del mes |

Aparte, en GitHub Actions: las páginas para Google, a la 1:10.

## El kit para la próxima app

Precios aproximados a diciembre de 2026: confírmalos antes de contratar.

| Para qué | Aquí se usa | Coste | Si no aplica |
|---|---|---|---|
| La página web | GitHub Pages | gratis | con servidor propio (Next.js): Vercel o Netlify |
| El dominio | GoDaddy | ≈ 20 US$ al año | cualquier registrador; ver `prompt-dominio-y-seo.md` |
| Base, cuentas, archivos y servidor | Supabase | gratis al empezar · Pro 25 US$/mes | sirve para casi cualquier app |
| Cobrar | Stripe | 2,9 % + 0,30 US$ por tarjeta · ACH 0,8 % | Mercado Pago o PayPal en Latinoamérica |
| Enviar correos | Resend | gratis hasta 3.000 al mes · luego 20 US$/mes | hay que verificar el dominio con registros DNS |
| Asistente con IA | Groq | gratis con límites · luego por uso | la API de Claude o la de OpenAI |
| WhatsApp | puente Baileys en Fly.io | pocos US$ al mes | no es oficial: lo seguro es la API de WhatsApp de Meta |
| De las redes al contacto | ManyChat | gratis básico · Pro ≈ 15 US$/mes | — |
| Medir visitas y anuncios | GA4 + píxel de Meta | gratis | los códigos en Configuración, no en el código |
| Videos y clases | YouTube + Google Meet | gratis | Meet gratis corta las reuniones en grupo a los 60 min |
| Pago local y tasa | Bancaribe + BCV | sólo Venezuela | fuera de Venezuela no hace falta |
| PDF, QR y Excel en el navegador | jsPDF · JSZip · qrcode-generator · SheetJS · pdf.js | gratis (código abierto, desde jsDelivr) | — |
| Código, revisión y publicación | GitHub + Actions | gratis en repositorio público | — |
| Pruebas | Playwright + Deno | gratis | `pruebas/simuladas/` |
| Quien construye | Claude Code | — | — |

## Seis reglas que se llevan a cualquier app

1. El navegador nunca habla con Stripe: pide el cobro a una función del servidor, que pone el importe.
2. Los avisos de fuera (Stripe, el banco) llegan firmados. Sin firma válida no se toca nada.
3. RLS encendida y cero políticas: todo pasa por funciones `SECURITY DEFINER` que miran `auth.uid()`.
4. Ninguna clave secreta en el repositorio: viven en Supabase. La clave publicable sí puede ir.
5. Los correos salen de una cola: si el proveedor falla, se reintenta solo.
6. Lo que Google lee se genera antes como HTML, y una tarea lo regenera cada noche.
