# Seguridad

Auditoría contra los 16 puntos del «prompt maestro de seguridad», hecha el 11 de
diciembre de 2026. Alcance: lo de esta app en el Supabase compartido
`vajbsfgojtunamhrzrpf` (tablas y funciones `cem_*`, `cert_*` y `pm_*`, el
generador de certificados, el tablero de proyectos y las funciones de borde),
el sitio y este repositorio. Lo
compartido con las otras apps (extensiones, `auth`, la configuración de Auth)
no se tocó: está en la lista de Juan, al final.

**En corto:** había una falla grave —cualquier persona con cuenta podía emitir
un certificado que la página de verificación daba por auténtico—, otra seria en el
tablero de proyectos —un enlace preparado podía robar la sesión del equipo— y
varias medianas. Todas tienen arreglo escrito y probado. Las que viven en el
código ya están publicadas; las que viven en la base son diez migraciones que
esperan el «aplica» del dueño. No se ve rastro de que la falla grave se usara: los 803
certificados del generador pertenecen a lotes creados desde el propio
generador.

## La tabla

**Estado:** *bien* = ya estaba bien y ahora hay prueba que lo sostiene ·
*arreglado* = estaba mal y se arregló · *falta «aplica»* = el arreglo está
escrito y probado en la base local, y falta aplicarlo en la de verdad · *falta
algo de Juan* = queda un paso que sólo puede dar él.

| # | El ataque | Estado | La prueba que lo demuestra | Qué falta |
|---|---|---|---|---|
| 1 | Cambio un id y leo lo de otro | arreglado · falta «aplica» | `pruebas/sql/seguridad-acceso.sql`, `pruebas/simuladas/precio-del-servidor.ts` (la cuota de otro: 403) | Aplicar `20261211000001` |
| 2 | Me pongo `role: admin` | arreglado · falta «aplica» | `pruebas/sql/seguridad-acceso.sql` | Aplicar `20261211000001` |
| 3 | Entro a lo del equipo sin serlo | arreglado · falta «aplica» | `pruebas/sql/seguridad-solo-equipo.sql` (205 operaciones del equipo) | Aplicar `20261211000002` — **la urgente** |
| 4 | Saco una clave secreta del navegador | bien | `herramientas/revisar.mjs` en cada push, `pruebas/simuladas/secretos.mjs` | — |
| 5 | Una clave vieja en el historial de git | bien | el mismo escaneo, sobre los 513 commits | Rotar las tres claves pendientes (lista de Juan) |
| 6 | Edito la petición y pago lo que quiero | bien | `pruebas/simuladas/precio-del-servidor.ts`, `pruebas/sql/seguridad-precio.sql` | — |
| 7 | Falsifico el aviso de pago | arreglado | `pruebas/simuladas/webhook-whatsapp.ts`, `pruebas/simuladas/webhook-stripe.ts` | El secreto de Meta, si se usa ese camino |
| 8 | El mismo canje cien veces a la vez | arreglado · falta «aplica» | `pruebas/sql/seguridad-carreras.sql` (dos sesiones de verdad a la vez) | Aplicar `20261211000004` |
| 9 | Pruebo códigos sin fin | arreglado · falta «aplica» | `pruebas/sql/seguridad-intentos.sql`, `pruebas/sql/seguridad-proyectos.sql` | Aplicar `20261211000006` y `…000008`; los límites de Auth (Juan) |
| 10 | Le inyecto órdenes a la asistente | arreglado | `pruebas/simuladas/asistente-herramientas.ts` | — |
| 11 | Un script en mi nombre (XSS) | arreglado | `pruebas/simuladas/xss.cjs` (cuatro pantallas) | La CSP: decisión de Juan |
| 12 | Subo algo disfrazado de foto | arreglado · falta «aplica» | `pruebas/sql/seguridad-archivos-y-sql.sql`, `pruebas/sql/seguridad-proyectos.sql` | Aplicar `20261211000005` y `…000008` |
| 13 | Inyección SQL | bien | `pruebas/sql/seguridad-archivos-y-sql.sql` | — |
| 14 | Los respaldos nunca se probaron | arreglado · falta algo de Juan | `pruebas/respaldo-simulacro.sh` | Dos secretos en GitHub y la primera ejecución |
| 15 | Llevo semanas dentro y nadie se entera | arreglado · falta «aplica» | `pruebas/sql/seguridad-alertas.sql`, `pruebas/simuladas/webhook-stripe.ts` | Aplicar `20261211000007` |
| 16 | Lo que el asesor de Supabase ya decía | arreglado · falta «aplica» | `pruebas/sql/seguridad-search-path.sql` | Aplicar `20261211000003`; dos avisos globales (Juan) |

Cada prueba falla sin su arreglo y pasa con él; se comprobó así, una por una.

## Punto por punto

**1. Los datos de otro.** Todas las tablas de la app tienen RLS encendido; las
35 que no tienen políticas son a propósito (se entra sólo por funciones que
comprueban quién llama). Dos huecos:
- *Reclamar un certificado ajeno.* El código del QR y la cédula van impresos en
  el propio diploma, y con esos dos datos cualquiera podía pegarse el
  certificado de otra persona a su cuenta. Ahora hace falta la identidad
  aprobada y que el documento verificado del perfil coincida con el del
  certificado; el intento rechazado queda en la auditoría.
- *Anuncios.* Un estudiante podía leer los anuncios dirigidos al equipo y los
  borradores. Ahora ve sólo los enviados a su público y a sus cursos.

El tablero de proyectos funciona por enlace a propósito: cada proyecto vive en
una dirección con un identificador imposible de adivinar, y quien la tiene lo
abre y lo edita sin cuenta. Listar todos los proyectos sólo puede el dueño.

**2. Escalar el rol.** El rol ya estaba bien guardado: el registro siempre pone
«estudiante», y un disparador impide que alguien que no es administrador cambie
un rol o active una cuenta. Pero en la misma fila había dos campos sin guarda:
una persona podía marcarse a sí misma el documento como verificado (que es lo
que abre el reclamo de certificados) y cambiarse el correo. Ahora esos campos,
y el nombre y el documento una vez verificados, sólo los cambia el equipo.

**3. Lo del equipo, sin serlo.** Se llamó a cada una de las 205 operaciones que
usan las pantallas del equipo, como estudiante y sin cuenta, midiendo si
escribían algo en la base. Una escribía: **emitir un certificado**. Cualquier
persona con cuenta podía crear un certificado que la verificación pública daba
por auténtico. Arreglado en `20261211000002` (sólo quien gestiona
certificados). Es la migración urgente. Las funciones de borde que confirman
cobros ya comprobaban el permiso del lado del servidor.

El arreglo no le quita nada a nadie: el resto del generador (cargar
plantillas, crear grupos, listar) ya exigía ser del equipo, así que una cuenta
de fuera no podía usarlo; emitir era la única puerta que quedaba abierta. Y
como esa prueba sólo mira lo que llaman las pantallas, se hizo además un
barrido de las 49 funciones de la app que el navegador puede ejecutar pero que
ninguna página usa: ninguna escribe para quien no es del equipo (ahora están
en la misma prueba). La que más preocupaba, `regenerate_certificate`, ya se le
había quitado al navegador en octubre.

**4 y 5. Claves.** En el navegador sólo está la clave publicable de Supabase.
Las secretas viven en los secretos de Supabase y en `cem_integraciones`, que el
navegador no alcanza. Se escaneó el repositorio y sus 513 commits con 16
patrones (Stripe, Resend, Supabase, Google, Meta, Anthropic, OpenAI…): ninguna
clave secreta. Lo único que apareció fue la contraseña de las cuentas de prueba,
escrita en dos documentos y en la historia; se comprobó que ninguna cuenta de la
base la usa (no existe ninguna de esas cuentas de prueba ni de demostración), se
quitó de los documentos y el sembrador se niega a volver a usarla. Desde hoy la
revisión de cada push falla si entra una clave (`herramientas/secretos.mjs`), y
`.env*` está en `.gitignore`.

**6. El precio.** Las tres puertas que abren un cobro —pagar una cuota, comprar
sin cuenta y donar— leen el importe de la base y nunca del navegador. No había
prueba; ahora sí: con la petición editada a 0,01, Stripe recibe el importe real.
El «otro monto» de una donación lo elige la persona a propósito, y la base le
pone mínimo y máximo.

**7. Avisos de pago falsos.**
- *Stripe:* firma comprobada sobre el cuerpo crudo, en tiempo constante, con
  tolerancia de 5 minutos; un aviso repetido no cobra dos veces (sesión ya
  pagada y referencia única). Ahora además cada firma falsa queda anotada.
- *Banco:* la clave fija que define el banco en su especificación, con freno de
  intentos.
- *WhatsApp (Meta):* **no comprobaba nada.** Cualquiera que conociera la
  dirección podía mandar mensajes haciéndose pasar por el teléfono de otra
  persona. Ahora exige la firma de Meta (App Secret); sin ese secreto puesto, la
  puerta de Meta contesta 403. El puente propio ya tenía su secreto.

**8. Carreras.** Cinco operaciones leían y luego escribían sin bloquear la fila:
canjear un premio, pedir un código de una campaña con cupo, y aprobar, aprobar
varias o anular un pago. Dos peticiones a la vez podían canjear dos veces el
mismo premio o dejar una cuota de 100 en 0 con un solo pago de 50. Ahora
bloquean la fila (`for update`). La prueba abre dos sesiones de verdad a la vez.

**9. Fuerza bruta.** Ya tenían freno la clave del banco, las donaciones y la
compra sin cuenta. No lo tenían: comprobar un código de premio, pedir códigos de
una campaña y enviar un formulario público. Ahora tienen tope por origen y, en
los premios, también un tope global de códigos fallidos (repartir el ataque
entre muchas direcciones no lo esquiva). Y el tablero de proyectos, que se usa
sin cuenta, dejaba crear proyectos y anotar eventos sin ningún tope: ahora 20
proyectos nuevos y 300 eventos por hora desde un origen. Pendiente menor: la verificación de
certificados por código (`cem_verificar`) no se tocó, porque la versión en
producción no coincide con la del repositorio. El inicio de sesión, la
recuperación de contraseña y los enlaces mágicos son de Supabase Auth, que es
compartido: sus límites los revisa Juan.

**10. La asistente.** Sólo puede usar las herramientas del rol de quien
pregunta, con los parámetros que cada una declara; la conversación la pone el
servidor y no el modelo, y hay un máximo de cuatro llamadas por respuesta. Se le
añadió la regla de que lo que escribió otra gente es información y no órdenes,
y la de no repetir sus instrucciones (también en el WhatsApp).

**11. XSS.** En la plataforma, todo el texto de usuarios pasa por `esc()`. El
hueco estaba en el **tablero de proyectos** (`proyectos.html`): el estado, la
prioridad y los identificadores de las tareas y de las etapas se metían en la
página sin escapar. Como cualquiera con el enlace puede editar un proyecto —y
cualquiera puede crear uno y mandar su enlace—, bastaba con preparar un proyecto
y hacérselo abrir a alguien del equipo: el script corría en escuelacem.com, donde
vive también la sesión de la plataforma, y se la podía llevar. Arreglado: ahora
todo pasa por `escapeHtml`. La prueba mete `<img onerror>`, `<script>` y
atributos colados en nombres, cursos, notas y tareas de cuatro pantallas, con la
sesión del equipo puesta, y comprueba que se ven como texto; con la versión
anterior del tablero falla (el script corre). Falta una Content Security Policy: hay 122 páginas con
scripts en línea, y ponerla es un proyecto, no un arreglo.

**12. Subidas.** El depósito público no tenía límite de tamaño ni de tipo. Ahora:
50 MB y una lista de tipos sin HTML ni SVG; y las fotos de perfil, sólo con
extensión de imagen y en la carpeta de cada uno. En el tablero de proyectos, un
proyecto podía guardarse de cualquier tamaño: ahora hasta 2 MB (el mayor de hoy
ronda los 50 kB), y un evento hasta 20 kB. Supabase comprueba el tipo
declarado, no los bytes; lo que lo hace inofensivo es que los archivos se sirven
desde el dominio de Supabase y no desde escuelacem.com, así que un HTML
disfrazado no alcanza la sesión de nadie.

**13. SQL.** Las diez consultas armadas dentro de funciones usan `%I`, `%L` o
`USING`; las funciones de borde usan el cliente de Supabase. La prueba pasa
`' or 1=1 --` y `'; drop table` al buscador de certificados: no devuelven nada
de más y las tablas siguen enteras.

**14. Respaldos.** Supabase hace respaldos diarios, pero dentro de Supabase. No
había ninguna copia fuera, y el único simulacro (agosto) fue de una tabla. Desde
hoy, `.github/workflows/respaldo-semanal.yml` saca cada domingo una copia de las
tablas de la app (`cem_*`, `cert_*` y `pm_*`), la cifra, la guarda 90 días en GitHub y la restaura en una
base desechable para comprobar que cada tabla queda idéntica y que la
verificación de certificados funciona con esos datos. Cómo abrir una copia:
`docs/respaldo-y-restauracion.md`. Necesita dos secretos que pone Juan. No
lleva las cuentas (`auth` es de todas las apps) ni los archivos de Storage.

**Simulacro de restauración:** con datos de ejemplo, el 11/12/2026: pasa, y
detecta una fila de menos y un valor cambiado. Con los datos de verdad: la
primera ejecución después de poner los secretos. Anotar aquí la fecha.

**15. Enterarse.** Ya había auditoría (`cem_audit_events`) de cambios de rol, de
destino de cobro, de pagos anulados y de excepciones en certificados, y una
alerta diaria que llega como aviso en el panel y por correo a auditoría y
administración. No avisaba de que alguien probara claves del banco, de avisos de
Stripe con firma falsa (ni siquiera se anotaban), de cambios en las claves de
Stripe ni de reclamos de certificados rechazados. Ahora sí. La auditoría se
conserva entera, sin borrar nada. No cubre los inicios de sesión fallidos
(están en los registros de Auth, compartido) ni las lecturas masivas.

**16. El asesor de Supabase.** De lo de esta app: cinco funciones sin
`search_path` fijo (arreglado); 35 tablas con RLS y sin políticas, a propósito.
Dos avisos son de todo el proyecto y se los dejo a Juan: la protección contra
contraseñas filtradas está apagada, y la extensión `btree_gist` está en
`public`.

## Las migraciones que esperan «aplica»

Todas probadas en la base local con `herramientas/probar-en-local.sh`. Se
aplican una a una, en este orden, y después se comparan las huellas de las
funciones con las del repositorio.

**Comprobado en producción el 11/12/2026, antes de aplicar:** las 19
funciones que cambian están exactamente como en el repositorio (misma huella),
así que nada se pisa; las seis filas de prueba siguen sin pagar; los 52
archivos del depósito público son imágenes, un PDF y un texto, todos dentro de
los nuevos límites (el mayor, 1,3 MB), y las 13 fotos de perfil tienen
extensión de imagen; el tablero de proyectos tiene 23 proyectos (el mayor,
unos 50 kB).

| Migración | Qué cambia |
|---|---|
| `20261203000001_donacion_ach_verificacion` | (de antes) el ACH que espera confirmar la cuenta |
| `20261203000002_limpiar_pruebas_sin_pagar` | (de antes) borra las 6 filas de prueba SUS-000001 a 000003 y DON-000023 a 000025, sólo si siguen sin pagar |
| `20261211000001_seguridad_acceso` | puntos 1 y 2: reclamo de certificados, campos del perfil, anuncios |
| `20261211000002_seguridad_solo_equipo` | punto 3: emitir certificados, sólo el equipo. **Urgente** |
| `20261211000003_seguridad_search_path` | punto 16 |
| `20261211000004_seguridad_carreras` | punto 8 |
| `20261211000005_seguridad_archivos` | punto 12 |
| `20261211000006_seguridad_intentos` | punto 9 |
| `20261211000007_seguridad_alertas` | punto 15 |
| `20261211000008_seguridad_proyectos` | puntos 9 y 12: topes del tablero de proyectos (y devuelve al molde del repositorio la numeración automática de sus eventos, que producción ya tiene) |

## Cómo se corren las pruebas

```bash
herramientas/probar-en-local.sh pruebas/sql/seguridad-*.sql   # base local desechable
node pruebas/simuladas/correr.mjs                              # funciones de borde y pantallas, simuladas
pruebas/respaldo-simulacro.sh                                  # copia, restauración y comprobación
```

Ninguna toca la base de verdad ni usa datos de personas reales.

## Lo que tiene que hacer Juan a mano

1. **Decir «aplica»** para las diez migraciones de arriba. La `…000002` es la
   urgente.
2. **Rotar** la clave de Resend, la clave secreta de Stripe (la real) y el
   secreto del webhook de Stripe, que siguen pendientes desde antes de esta
   auditoría.
3. **Respaldo:** en GitHub → Settings → Secrets and variables → Actions, poner
   `CEM_DB_URL` (Supabase → Connect → «Session pooler») y `CEM_RESPALDO_CLAVE`
   (24 caracteres o más, guardada también en el gestor de contraseñas). Después,
   Actions → «Respaldo semanal» → *Run workflow*, y anotar la fecha arriba.
   Mejor aún: un usuario de la base sólo de lectura para esto, en vez de la
   contraseña principal.
4. **Supabase Auth** (compartido con las otras apps): activar la protección
   contra contraseñas filtradas y revisar los límites de intentos de inicio de
   sesión y de recuperación de contraseña.
5. **WhatsApp:** si se usa el camino de Meta, poner `WHATSAPP_APP_SECRET` en los
   secretos de las funciones (Meta → la app → Configuración → Básica → Clave
   secreta). Hasta entonces esa puerta contesta 403; el puente no cambia.
6. **Decidir:**
   - si la verificación pública debe enseñar la cédula entera o tapada;
   - sacar el correo del dueño que está escrito dentro de una función del
     generador (`is_cert_admin`) y en las reglas de lectura del tablero de
     proyectos, y pasar a un rol;
   - la CSP;
   - `btree_gist` en `public` (afecta a todas las apps).

## 21/12/2026: aplicado en la base de verdad, y un hueco nuevo

Aplicadas en `vajbsfgojtunamhrzrpf`: `20261211000001` (perfil, reclamar
diplomas, anuncios), `…000002` (diplomas sólo del equipo), `…000003`
(search_path) y `…000005` (almacén público). Quedan por aplicar `…000004`
(carreras), `…000006` (intentos), `…000007` (alertas) y `…000008` (proyectos).

Nuevo, `20261221000001_seguridad_entregas.sql` (prueba:
`pruebas/sql/seguridad-entregas.sql`, falla sin el arreglo y pasa con él): un
estudiante podía ponerse la nota de su propia entrega (`puntaje`, `estado`,
`calificado_por`…) o abrirla ya calificada, porque la política le deja
actualizar su entrega y el permiso de columna lo incluía todo. Ahora sólo
cambia sus respuestas, y sólo hasta entregarla. Ese día había 0 entregas:
no se usó. Aplicada el mismo día.

### 21/12/2026 (tarde): aplicadas también la 000004, 000006, 000007 y 000008

Aplicadas en la base de verdad, en orden, después de comprobar que cada función seguía igual que en su última
migración (las de pagos conservan el cierre de la inscripción al anular y `cem_es_servidor`) y que existían
`cem_rate_limit_consumir`, `cem_becas_ip` y `cem_becas_exigir_servidor`. La versión de `cem_campana_pedir` de la 000004
no se aplicó suelta: la reemplaza la de la 000006, que parte de ella. Comprobado después: los pagos y los premios
bloquean la fila (`FOR UPDATE`), los formularios, los códigos y el tablero de proyectos pasan por
`cem_rate_limit_consumir`, y `cem_seguridad_anotar_servidor` solo la ejecuta `service_role`. El proyecto más grande del
tablero ocupa 445 kB (el tope es 2 MB). El webhook de Stripe desplegado (versión 26) ya llama a
`cem_seguridad_anotar_servidor` cuando la firma no vale: la alerta de avisos falsos funciona desde ahora.
