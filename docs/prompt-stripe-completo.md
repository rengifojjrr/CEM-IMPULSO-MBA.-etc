# Prompt portátil · Stripe completo en otra página

Para pegarle a **otro proyecto** que cobra con Stripe. Copia todo lo que hay
entre las líneas `─────` y pégalo tal cual en la sesión de ese proyecto. Esa
sesión mira el código, pregunta lo que le falte y deja montados los productos,
el cobro, el aviso de Stripe y la contabilidad, con sus pruebas.

Es el mismo montaje que funciona aquí: la página en **GitHub Pages** y el
servidor en **Supabase** (Postgres y Edge Functions), sin Vercel. La ventaja
para Stripe es que el aviso de pago llega a una dirección de Supabase que no
cambia nunca, ni al poner el dominio propio. Las decisiones que pide —importe
siempre desde el servidor, aviso firmado e idempotente, una sola puerta al
libro de pagos, sin «Adaptive Pricing»— vienen de lo que funcionó y de lo que
falló en producción.

---

─────────────────────────────────────────────────────────────────────────────

Quiero dejar los cobros con Stripe de esta página montados de forma profesional y completa. Ya tengo las claves de Stripe. La página se publica en GitHub Pages (por ahora en tuusuario.github.io/nombre-del-repo, sin dominio propio) y el servidor es Supabase: base de datos Postgres y Edge Functions. Nada de Vercel. Háblame en español y explícamelo como si no supiera nada de técnica.

ANTES DE TOCAR NADA
1. Mira el proyecto y dime en dos líneas qué encontraste:
   · si es HTML suelto o algo que se compila (React, Vite…);
   · si ya está en GitHub y si ya usa Supabase;
   · si ya hay algo de Stripe.
2. Busca dónde están las claves de Stripe. No las imprimas nunca. Si hay alguna escrita en el código o en el repositorio, sácala de ahí y dime que la cambie en Stripe, porque ya está expuesta (el repositorio de GitHub Pages suele ser público).
3. Si no hay proyecto de Supabase, dime cómo crearlo y qué datos necesitas de él.
4. Pregúntame solo lo que no puedas averiguar tú, todo junto en un solo mensaje: qué vendo (productos sueltos, cuotas, suscripciones), en qué moneda, si se puede comprar sin cuenta y si quiero ACH (pago desde cuenta bancaria de EE. UU.).

CÓMO SE REPARTE EL TRABAJO
- GitHub Pages solo sirve la página: archivos, sin servidor.
  · Si se compila (Vite, React…), una GitHub Action la construye y la publica.
  · La ruta base es /nombre-del-repo/: todas las rutas tienen que funcionar con esa base y luego con el dominio, sin tocar nada.
- Todo lo que necesita una clave secreta va en Supabase:
  · Edge Functions para abrir el cobro y recibir el aviso de Stripe;
  · Postgres para los datos y las reglas;
  · pg_net para llamar a Stripe desde la base;
  · pg_cron para las tareas con reloj.
- En la página solo pueden ir la URL de Supabase y su clave publicable (anon/publishable), que son públicas por diseño. Nunca la service_role ni ninguna clave de Stripe salvo la pk_.
- Todo cambio de la base va como migración en supabase/migrations/, con su prueba.
- Una GitHub Action sube solas las Edge Functions a Supabase en cada cambio (supabase/setup-cli + supabase functions deploy). El token va en los Secrets de GitHub Actions: SUPABASE_ACCESS_TOKEN y el id del proyecto.

1. Las claves y los modos
- Las claves de Stripe (sk_, pk_, whsec_) se guardan en una tabla de integraciones de la base:
  · RLS encendida y sin ninguna política, así que el navegador no la puede leer;
  · se escribe solo desde el panel de administración, con una función SECURITY DEFINER que exige ser administrador;
  · la leen las Edge Functions (con la service_role) y la propia base (para crear productos con pg_net).
  Así se cambia de modo prueba a modo real desde el panel, sin desplegar nada.
- Primero todo en modo prueba (sk_test, pk_test y un webhook de prueba). El modo real tiene OTRAS claves y OTRO webhook, con su propio whsec.
- En el panel, un estado visible: «falta la clave», «falta el webhook», «en pruebas» o «cobrando». Cada cambio de claves o de modo queda anotado en una tabla de auditoría, con quién y cuándo.

2. Los productos los decide la app, y Stripe los copia solo
- La fuente de verdad de los productos y sus precios es MI base, no el panel de Stripe.
- Un disparador en la tabla de productos, al crear o editar, llama a Stripe con pg_net:
  · POST /v1/products con un id fijo y predecible: un prefijo + el id interno (así reintentar no duplica);
  · con metadata[id_interno], nombre, descripción e imagen;
  · activo solo si está publicado en la app.
- Guarda el id de la petición en el producto. Una tarea de pg_cron, cada minuto, lee la respuesta en net._http_response y deja el estado «sincronizado» o «falló: <mensaje>». Si Stripe dice que el producto ya existe, la próxima vez se actualiza en vez de crearse.
- Si la sincronización falla, el cobro NO se bloquea: se cobra con el nombre del producto en línea (price_data.product_data).
- Los importes NO se guardan como Price fijos: en cada cobro la Edge Function lee el precio de la base y lo manda con price_data (unit_amount en céntimos y currency). Para suscripciones, igual, con price_data.recurring.

3. Abrir el cobro: una Edge Function
- Una función stripe-checkout. La página le pide «quiero pagar ESTO» (un id de pedido o de producto); la función calcula el importe desde la base. Jamás se acepta un importe que venga del navegador.
- Si el comprador tiene cuenta, la función comprueba su sesión (el JWT de Supabase) y que el pedido sea suyo. Si se compra sin cuenta, la cuenta se crea solo cuando el pago está confirmado, no antes.
- CORS: solo responde a los orígenes permitidos, en una lista: el de github.io, el dominio futuro y localhost para probar.
- Crea la Checkout Session con:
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
- Las direcciones de vuelta salen de un ajuste SITE_URL guardado en la base (hoy https://tuusuario.github.io/nombre-del-repo, mañana el dominio). No se escriben a mano en el código.

4. El aviso de Stripe: otra Edge Function, lo que da el pago por hecho
- Una función stripe-webhook, desplegada con --no-verify-jwt: quien llama es Stripe, que no tiene sesión de Supabase. Por eso la firma es LA seguridad.
- Su dirección es https://<id-del-proyecto>.supabase.co/functions/v1/stripe-webhook y no cambia nunca, ni al poner el dominio.
- Se verifica la firma con el whsec, sobre el cuerpo CRUDO (await req.text(), antes de parsear nada), con 5 minutos de tolerancia y comparación de tiempo constante. Sin firma válida: 401 y no se toca nada.
- Nada de lo que pasa en la página de «gracias» da un pago por hecho: solo este aviso.
- Eventos a escuchar:
  · checkout.session.completed;
  · checkout.session.async_payment_succeeded y checkout.session.async_payment_failed (ACH);
  · checkout.session.expired;
  · si hay suscripciones: invoice.paid, invoice.payment_failed, customer.subscription.updated y customer.subscription.deleted;
  · para devoluciones: charge.refunded.
- Si payment_status no es «paid» (ACH en camino), el pedido queda «en camino», no pagado. Si Stripe pide confirmar la cuenta con microdepósitos (payment_intent en requires_action con verify_with_microdeposits), guarda hosted_verification_url y la fecha de llegada, y enséñale al cliente qué le falta hacer y el botón para hacerlo.
- Idempotente: Stripe reintenta el mismo aviso durante días. La referencia del pago (payment_intent) es ÚNICA en el libro, y una sesión ya marcada como pagada no se vuelve a procesar. Un aviso repetido contesta 200 y no hace nada.
- Responde 200 a lo que no te interesa. Devuelve 500 solo si falla la base (así Stripe reintenta cuando esté arreglado). Un dato que no cuadra se anota y se contesta 200: un error haría que Stripe insistiera durante días por algo que no se arregla solo.
- La función no escribe en las tablas directamente: llama a funciones de la base que solo puede ejecutar la service_role.

5. La contabilidad, en la base
- Un libro de pagos, con una fila por cobro: importe bruto, moneda, método («Tarjeta (Stripe)», «ACH (Stripe)», «Transferencia»…), referencia única, pedido, cliente, fecha y estado (por verificar / confirmado / devuelto / fallido).
- Cada método lleva a una CARTERA (dónde está el dinero: «Stripe», «Banco»…), para poder ver los ingresos por canal y cuadrar contra el extracto.
- UNA sola función de la base mete pagos en el libro. La usan el webhook de Stripe y la aprobación manual de un pago por transferencia. Dos caminos con reglas distintas es como acaban sin cuadrar las cuentas.
- Si se cobra en otra moneda, se guarda la tasa usada en ese pago (se congela). Nunca se recalcula la historia.
- Comisiones: guarda el bruto. Si puedes, guarda también la comisión y el neto desde el balance_transaction del cobro.
- Devoluciones: charge.refunded deja el pago como devuelto (o con una fila negativa), sin borrar nada.
- Cierre de mes: un informe en el panel que suma lo confirmado por método, cartera y producto.
- Recibo:
  · al confirmarse el pago, la base deja un correo en una cola;
  · pg_cron y pg_net lo mandan con Resend (u otro proveedor) cada minuto, con reintentos, y una sola vez por pago;
  · una página de recibo con un enlace imposible de adivinar.
- Rescate: una tarea de pg_cron cada hora busca sesiones «abiertas» de más de 1 hora, le pregunta a Stripe cómo quedaron y asienta las pagadas a las que nunca les llegó el aviso.

6. Seguridad
- RLS encendida en todas las tablas, sin políticas, y todo el acceso por funciones SECURITY DEFINER que comprueban auth.uid() y el rol, con «revoke all … from public, anon». Las que solo llama el servidor, «grant execute» solo a service_role.
- Solo un administrador puede cambiar claves, el modo o los precios.
- Nada secreto en el repositorio. La clave publicable de Supabase sí puede ir: lo que protege los datos son las funciones, no esconderla.

PRUEBAS (en modo prueba, antes de nada real)
- Migraciones probadas en una base local desechable antes de aplicarlas.
- La función del webhook probada con Deno, con Stripe y la base simulados:
  · aviso bien firmado → pago asentado;
  · firma falsa → 401;
  · aviso repetido → nada nuevo;
  · ACH en camino → no pagado;
  · ACH que entra → pagado;
  · la base falla → 500.
- Una compra real en modo prueba desde la página publicada en github.io, con la tarjeta 4242 4242 4242 4242 (fecha futura y cualquier CVC). Después, 4000 0025 0000 3155 (pide 3D Secure) y 4000 0000 0000 0002 (rechazada).
- Comprueba y enséñame:
  · el pedido se desbloquea;
  · el pago está en el libro con su método y su cartera;
  · llegó el correo;
  · en Stripe → Webhooks, el aviso salió con respuesta 200;
  · en los logs de la función, sin errores.
- Comprueba que está publicado pidiendo la página con curl, no mirando el estado de GitHub Actions.

AL TERMINAR, dame:
1. Qué cambiaste, en una lista corta.
2. Lo que tengo que hacer YO en Stripe, con la ruta exacta de cada menú:
   · crear el webhook con la URL de Supabase y los eventos;
   · revelar el whsec y pegarlo en el panel;
   · activar ACH si lo quiero;
   · los datos públicos del negocio y el descriptor del extracto;
   · decidir si los recibos los manda Stripe o los mandamos nosotros (que no lleguen dos).
3. Lo que tengo que hacer YO en Supabase:
   · activar pg_net y pg_cron;
   · Authentication → URL Configuration: la dirección de github.io en Site URL y en Redirect URLs.
4. Lo que tengo que hacer YO en GitHub:
   · Settings → Pages (rama o Action);
   · Settings → Secrets → Actions: SUPABASE_ACCESS_TOKEN y el id del proyecto.
5. Cómo pasar a modo real: claves nuevas, webhook nuevo, whsec nuevo y una compra pequeña de verdad.
6. Qué cambiar el día que ponga el dominio propio:
   · el CNAME y el DNS hacia GitHub Pages, y «Enforce HTTPS»;
   · SITE_URL;
   · la lista de orígenes permitidos;
   · las URLs de Auth de Supabase.
   El webhook de Stripe NO cambia.

No me pidas permiso para cada cosa pequeña: hazlo, pruébalo y al final dime qué hiciste y qué me toca a mí. Antes de decir «listo», compruébalo de verdad.

─────────────────────────────────────────────────────────────────────────────
