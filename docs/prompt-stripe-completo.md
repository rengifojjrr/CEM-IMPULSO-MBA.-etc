# Prompt portátil · Stripe completo en otra página

Para pegarle a **otro proyecto** que cobra con Stripe. Copia todo lo que hay
entre las líneas `─────` y pégalo tal cual en la sesión de ese proyecto. Esa
sesión mira el código, pregunta lo que le falte y deja montados los productos,
el cobro, el aviso de Stripe y la contabilidad, con sus pruebas.

Está pensado para una página que todavía vive en una dirección provisional
(Vercel o similar) y ya tiene sus claves de Stripe. Las decisiones que pide
—importe siempre desde el servidor, aviso firmado e idempotente, una sola
puerta al libro de pagos, sin «Adaptive Pricing»— vienen de lo que funcionó y
de lo que falló en producción.

---

─────────────────────────────────────────────────────────────────────────────

Quiero dejar los cobros con Stripe de esta página montados de forma profesional y completa. Ya tengo las claves de Stripe. La página está (por ahora) en Vercel, sin dominio propio; más adelante le pondré uno. Háblame en español y explícamelo como si no supiera nada de técnica.

ANTES DE TOCAR NADA
1. Mira el proyecto y dime en dos líneas qué encontraste: framework, dónde corre el código de servidor (rutas API de Vercel, Supabase Edge Functions u otro), qué base de datos hay y si ya hay algo de Stripe.
2. Busca dónde están las claves. No las imprimas nunca. Si hay alguna escrita en el código o en el repositorio, sácala a variables de entorno (en Vercel: Settings → Environment Variables; o en los secretos del servidor que se use) y dime que la cambie en Stripe, porque ya está expuesta.
3. Pregúntame solo lo que no puedas averiguar tú, todo junto en un solo mensaje: qué vendo (productos sueltos, cuotas, suscripciones), en qué moneda, si se puede comprar sin cuenta y si quiero ACH (pago desde cuenta bancaria de EE. UU.).

LO QUE QUIERO, PIEZA POR PIEZA

1. Las claves y los modos
- La clave secreta (sk_…) y el secreto del webhook (whsec_…) viven solo en el servidor. En el navegador solo puede ir la publicable (pk_…).
- Primero todo en modo prueba (sk_test, pk_test y un webhook de prueba). El modo real tiene OTRAS claves y OTRO webhook, con su propio whsec.
- En el panel de administración, un estado visible: «falta la clave», «falta el webhook», «en pruebas» o «cobrando». Cada cambio de claves o de modo queda anotado con quién y cuándo.

2. Los productos los decide la app, y Stripe los copia solo
- La fuente de verdad de los productos y sus precios es MI base de datos, no el panel de Stripe.
- Al crear o editar un producto en la app, se crea o actualiza solo en Stripe:
  · con un id fijo y predecible: un prefijo + el id interno (así reintentar no duplica);
  · con metadata[id_interno];
  · con nombre, descripción e imagen;
  · activo solo si está publicado en la app.
- Si Stripe responde con error, se guarda en el producto (estado «sincronizado / pendiente / falló», con el mensaje) y se reintenta. Si la sincronización falla, el cobro NO se bloquea: se cobra con el nombre del producto en línea (price_data.product_data).
- Los importes NO se guardan como Price fijos copiados a mano: en cada cobro el servidor lee el precio de la base y lo manda con price_data (unit_amount en céntimos y currency). Para suscripciones, igual, con price_data.recurring.

3. Abrir el cobro: solo el servidor
- El navegador pide «quiero pagar ESTO» (un id de pedido o de producto) a un endpoint del servidor. El servidor calcula el importe desde la base; jamás se acepta un importe que venga del navegador.
- El endpoint crea la Checkout Session de Stripe con:
  · mode payment (o subscription);
  · payment_method_types explícitos (card y, si lo quiero, us_bank_account con verification_method automatic);
  · adaptive_pricing[enabled]=false, para cobrar y enseñar siempre en MI moneda;
  · managed_payments[enabled]=false, porque las cuentas nuevas de Stripe rechazan payment_method_types si eso está encendido;
  · client_reference_id y metadata con el id del pedido y del cliente;
  · customer_email si lo tengo;
  · payment_intent_data[description] legible;
  · success_url con ?session_id={CHECKOUT_SESSION_ID} y cancel_url.
- Cabecera Idempotency-Key = pedido + importe + el cuarto de hora actual. Así dos clics no abren dos cobros. Y no se usa una clave de idempotencia sin ese cuarto de hora: Stripe guarda la respuesta (también los errores) 24 horas, y un error quedaría «en conserva» un día entero.
- Guarda cada sesión en una tabla: session_id, pedido, importe, moneda, estado (abierta / pagada / expirada) y fechas.
- Las direcciones de vuelta salen de una variable SITE_URL (hoy la de producción de Vercel, mañana el dominio). No se escriben a mano en el código.

4. El aviso de Stripe (webhook): lo que da el pago por hecho
- Un endpoint público solo para Stripe. Se verifica la firma con el whsec, sobre el cuerpo CRUDO de la petición (en Next.js: await req.text(), nunca el JSON ya parseado), con 5 minutos de tolerancia y comparación de tiempo constante (o stripe.webhooks.constructEvent). Sin firma válida: 401 y no se toca nada.
- Nada de lo que pasa en la página de «gracias» da un pago por hecho: solo el webhook.
- Eventos a escuchar:
  · checkout.session.completed;
  · checkout.session.async_payment_succeeded y checkout.session.async_payment_failed (ACH);
  · checkout.session.expired;
  · y si hay suscripciones: invoice.paid, invoice.payment_failed, customer.subscription.updated y customer.subscription.deleted.
  · Para devoluciones: charge.refunded.
- Si payment_status no es «paid» (ACH en camino), el pedido queda «en camino», no pagado. Si Stripe pide confirmar la cuenta con microdepósitos (payment_intent en requires_action con verify_with_microdeposits), guarda hosted_verification_url y la fecha de llegada, y enséñale al cliente qué le falta hacer y el botón para hacerlo.
- Idempotente: Stripe reintenta el mismo aviso durante días. Guarda el id de cada evento procesado y pon la referencia del pago (payment_intent) como ÚNICA en el libro. Un aviso repetido contesta 200 y no hace nada.
- Responde 200 a lo que no te interesa. Devuelve 500 solo si falla TU base (así Stripe reintenta cuando esté arreglado). Un dato que no cuadra se anota y se contesta 200: un error haría que Stripe insistiera durante días por algo que no se arregla solo.
- En Vercel: que ningún middleware de login ni la «Deployment Protection» bloquee esa ruta. Si no, Stripe recibe 401/403 y nunca llega nada. Usa la dirección estable de producción (proyecto.vercel.app), nunca la de un deploy de vista previa.

5. La contabilidad
- Un libro de pagos, con una fila por cobro: importe bruto, moneda, método («Tarjeta (Stripe)», «ACH (Stripe)», «Transferencia»…), referencia única, pedido, cliente, fecha y estado (por verificar / confirmado / devuelto / fallido).
- Cada método lleva a una CARTERA (dónde está el dinero: «Stripe», «Banco»…), para poder ver los ingresos por canal y cuadrar contra el extracto.
- UNA sola función o puerta mete pagos en el libro. La usan el webhook de Stripe y la aprobación manual de un pago por transferencia. Dos caminos con reglas distintas es como acaban sin cuadrar las cuentas.
- Si se cobra en otra moneda, se guarda la tasa usada en ese pago (se congela). Nunca se recalcula la historia.
- Comisiones: guarda el bruto. Si puedes, guarda también la comisión y el neto desde el balance_transaction del cobro.
- Devoluciones: charge.refunded deja el pago como devuelto (o con una fila negativa), sin borrar nada.
- Cierre de mes: un informe que suma lo confirmado por método, cartera y producto.
- Recibo: al confirmarse, un correo una sola vez (con clave de idempotencia por pago), y una página de recibo con un enlace imposible de adivinar.
- Rescate: una tarea programada cada hora busca sesiones «abiertas» de más de 1 hora, le pregunta a Stripe cómo quedaron y asienta las pagadas a las que nunca les llegó el aviso.

6. Seguridad
- Si la base es Supabase: RLS encendida, sin políticas, y todo el acceso por funciones SECURITY DEFINER que comprueban auth.uid() y el rol. Las funciones que solo debe llamar el servidor no las puede ejecutar nadie más.
- Solo un administrador puede cambiar claves, el modo o los precios.
- Nada secreto en el repositorio.

PRUEBAS (en modo prueba, antes de nada real)
- Pruebas automáticas del webhook con Stripe simulado:
  · aviso bien firmado → pago asentado;
  · firma falsa → 401;
  · aviso repetido → nada nuevo;
  · ACH en camino → no pagado;
  · ACH que entra → pagado;
  · error de la base → 500.
- Una compra real en modo prueba con la tarjeta 4242 4242 4242 4242 (fecha futura y cualquier CVC). Después, 4000 0025 0000 3155 (pide 3D Secure) y 4000 0000 0000 0002 (rechazada).
- Comprueba y enséñame:
  · el pedido se desbloquea;
  · el pago está en el libro con su método y su cartera;
  · llegó el correo;
  · en Stripe → Webhooks, el aviso salió con respuesta 200.
- Usa Stripe CLI (stripe listen --forward-to …, stripe trigger …) si sirve.

AL TERMINAR, dame:
1. Qué cambiaste, en una lista corta.
2. Lo que tengo que hacer YO en Stripe, con la ruta exacta de cada menú: crear el webhook con la URL y los eventos, revelar y pegar el whsec, activar ACH si lo quiero, los datos públicos del negocio y el descriptor del extracto, y si los recibos los manda Stripe o los mandamos nosotros (que no lleguen dos).
3. Lo que tengo que hacer YO en Vercel: las variables de entorno y en qué entorno va cada una, y la Deployment Protection.
4. Cómo pasar a modo real: claves nuevas, webhook nuevo, whsec nuevo y una compra pequeña de verdad.
5. Qué cambiar el día que ponga el dominio propio: SITE_URL, la URL del webhook en Stripe (en prueba y en real) y las URLs de login si hay.

No me pidas permiso para cada cosa pequeña: hazlo, pruébalo y al final dime qué hiciste y qué me toca a mí. Antes de decir «listo», compruébalo de verdad.

─────────────────────────────────────────────────────────────────────────────
