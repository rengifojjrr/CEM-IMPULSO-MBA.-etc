# Pruebas simuladas

A diferencia de `pruebas/casos`, éstas **no entran con ninguna cuenta ni tocan
la base de verdad**: sirven el repositorio tal cual (como GitHub Pages) y
contestan ellas mismas a Supabase y a Stripe. Por eso se pueden correr en
cualquier momento, también antes de aplicar una migración, y no dejan nada
escrito en ningún sitio.

```bash
node pruebas/simuladas/correr.mjs                 # todas
node pruebas/simuladas/correr.mjs /tmp/capturas   # y guarda capturas de pantalla
node pruebas/simuladas/recibo-verificar.cjs       # una sola
```

Hace falta Node 20 o superior y Playwright con Chromium (el de
`/opt/pw-browsers/chromium` si existe; si no, el de Playwright). La prueba del
webhook necesita además [Deno](https://deno.com); sin él, se salta y lo dice.
Los PDF se cuentan con `pdfinfo` (poppler-utils) si está instalado.

| Archivo | Qué protege |
|---|---|
| `recibo-verificar.cjs` | el recibo de una donación por ACH a la que le falta confirmar la cuenta: los pasos, el día que llega el depósito, el botón a Stripe (y sólo a Stripe), en español, en inglés y en el teléfono; y que sin esos datos siga diciendo «en camino» |
| `certificados-telefono.cjs` | la pantalla de certificados del equipo a 390 y a 1280 px: nada se sale a lo ancho, el selector de archivo cabe y ninguna celda se parte letra por letra |
| `certificados-funciones.cjs` | buscar varias cédulas o nombres a la vez, el botón «⬇ PDF» de cada certificado y «Descargar PDF» en la página pública de verificación |
| `tarjetas-telefono.cjs` + `.html` | la regla general de `styles.css` que convierte las tablas del panel en tarjetas en el teléfono |
| `webhook-stripe.ts` | el webhook de Stripe: qué función de la base llama con cada aviso, la firma, y que si Stripe o la base fallan siga como antes |
| `xss.cjs` | que un script metido en un nombre, un curso o una nota se vea como texto y no corra (verificación pública, certificados del equipo, recibo) |
| `secretos.mjs` | que la revisión detecte una clave secreta escrita en el repositorio (Stripe, Resend, Supabase, Google, Meta…) y deje pasar las públicas |
| `asistente-herramientas.ts` | que la asistente sólo pueda usar las herramientas de su rol, con los parámetros declarados, aunque el modelo pida otra cosa |
| `webhook-whatsapp.ts` | la puerta de Meta del webhook de WhatsApp: sin la firma de Meta (App Secret), 403 |
| `precio-del-servidor.ts` | que pagar una cuota, comprar sin cuenta y donar cobren lo que dice la base aunque la petición venga editada con otro importe, y que no se pueda abrir el cobro de la cuota de otro |
| `comun.cjs` | lo que comparten: el servidor de archivos, la sesión falsa y la base simulada |

Si una prueba falla, el mensaje dice qué esperaba y qué encontró. Si cambia
algo a propósito (un texto, un tamaño), se cambia la prueba en el mismo commit.
