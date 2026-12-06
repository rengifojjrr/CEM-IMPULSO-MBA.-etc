# Cómo se trabaja en este repositorio

## Publicar es parte del trabajo, no un paso aparte

**Todo va a `main` automáticamente, sin preguntar.** Lo pidió el dueño del
repositorio con esas palabras: «pon todo siempre en Main automáticamente».

El ciclo completo de cualquier cambio es:

```
rama de trabajo → comprobaciones → commit → main → push → comprobar en vivo
```

Concretamente, y en este orden:

1. Desarrollar en la rama de trabajo, como siempre.
2. `node herramientas/revisar.mjs` y `node herramientas/revisar-seo.mjs`. Si algo
   falla, se arregla antes de seguir. No se publica en rojo.
3. Commit en la rama, y `git push -u origin <rama>`.
4. `git checkout main && git merge --ff-only <rama> && git push origin main`.
5. Comprobar que está publicado de verdad (ver más abajo).

No hay que pedir permiso en cada paso: el permiso está dado aquí. Lo que sí hay
que hacer es **decir qué se publicó**, porque quien lo lee necesita saber qué
acaba de cambiar para los estudiantes.

### Lo que eso significa, dicho una vez

`main` es lo que sirve GitHub Pages. Un push a `main` no es guardar el trabajo:
es publicarlo en escuelacem.com, para los estudiantes y para quien llegue desde
Google. Por eso el paso 2 no es opcional y por eso se comprueba en vivo después.

## Comprobar que algo está publicado

**No se mira Actions.** La API de GitHub deja ejecuciones de
`pages build and deployment` marcadas como `queued` durante horas aunque el
despliegue ya haya ocurrido — está documentado en `docs/lo-que-falta.md` §1.0,
con la falsa alarma que lo demostró.

La forma fiable es pedir el archivo y comparar:

```
curl -sS https://escuelacem.com/<lo que sea> | grep <lo que debería decir>
```

Suele tardar uno o dos minutos desde el push.

## Los archivos generados no se editan a mano

Los escribe `node herramientas/generar-seo.mjs` desde el catálogo publicado:

```
/index.html   /contacto.html   /preguntas-frecuentes.html   /404.html
/programas/   /sitemap.xml     /robots.txt
```

Una tarea automática los regenera cada día, así que **un cambio a mano dura
hasta mañana**. Lo que hay que tocar es la plantilla, dentro de `generar-seo.mjs`.

Y cuando esos archivos den conflicto al fusionar —pasa, porque la tarea diaria
los reescribe—, el conflicto no se resuelve a mano: se resuelve volviendo a
generarlos.

```
git checkout --ours -- <los que chocaron>
node herramientas/generar-seo.mjs
```

## El repositorio es público

Nada secreto entra aquí: ni claves de API, ni contraseñas, ni el correo de
nadie. Las claves de prueba salen de la variable `CEM_PASS` y no se escriben en
ningún archivo. La clave publicable de Supabase sí puede estar en el código —es
pública por diseño, y lo que protege los datos son las funciones del servidor,
no esconderla.

## Cómo está montada la seguridad de la base

El patrón de la casa, y conviene seguirlo en lo nuevo: **RLS encendida, cero
políticas, y todo el acceso por funciones `SECURITY DEFINER`**, con

```sql
revoke all on function ... from public, anon;
grant execute on function ... to authenticated;
```

Una función que reciba «de quién son los datos» como parámetro está mal: se
atiene a `auth.uid()` y comprueba ella misma de quién es lo que devuelve.

<!-- supabase-compartido:inicio -->
## Supabase compartido: cada app toca solo lo suyo

El proyecto de Supabase `vajbsfgojtunamhrzrpf` lo comparten varias apps de Juan (IAM-IGO, Tumbo (Marketplace), Pasarelas, Mi tienda, Cotizaciones interactivas, Registro forestal, FB 360, Orlando (KKG), Tabaco y otras).
**Lo de esta app (CEM) es:** las tablas y funciones `public.cem_*`, `public.cert_*` y `public.pm_*`, los trabajos de pg_cron `cem_*` y `cem-*`, las funciones de borde `cem-*`, los buckets `cem-*`, el disparador `cem_on_auth_user_created` y los esquemas `respaldo_20260823` y `semilla`. Todo lo demás, aunque esté en `public`, es de otra app.

1. Solo se crea, cambia o borra lo de esta app. Nada ajeno: ni tablas, funciones, políticas, disparadores, buckets,
   trabajos de pg_cron, funciones de borde ni secretos.
2. Nada en bloque por exclusión. Un bucle sobre funciones, tablas, políticas o permisos (revoke/grant, search_path,
   propietario, `alter default privileges`) se filtra por el prefijo o el esquema de esta app (lista blanca), nunca
   «todo `public` menos…». Antes de aplicarlo, un SELECT que liste exactamente lo que toca, sin nada ajeno.
3. Nunca `supabase db push` ni `supabase db reset` sobre este proyecto (solo contra el Supabase local de Docker), ni
   volver a correr un volcado completo. Las migraciones se aplican una a una, cuando Juan dice «aplica».
4. No se mueven, borran, recrean ni cambian las extensiones (pgcrypto, pg_net, pg_cron…), los disparadores de
   eventos, los permisos por omisión de `public` ni el vault.
5. pg_cron: solo los trabajos con el prefijo de esta app, por nombre. Nada de `cron.unschedule` en bloque ni
   `delete from cron.job`.
6. `auth.users` es de todas: cada app tiene su disparador al crear un usuario (`cem_`, `estudio_`, `forest_`). Nunca
   se toca uno ajeno, y el propio no puede lanzar un error: si falla, nadie se puede registrar en ninguna app.
7. Storage: solo los buckets y las políticas con el prefijo de esta app, y toda política filtrada por `bucket_id`.
   Una política sin ese filtro abre los archivos de todas las apps.
8. Los secretos de las funciones de borde son de todo el proyecto: nombres con el prefijo de esta app, y nunca
   `supabase secrets unset` ni sobrescribir uno ajeno.
9. `drop … cascade` solo después de un SELECT de dependencias que muestre que todo lo que arrastra es de esta app.
10. Antes de una limpieza en bloque o de «empezar de cero», listar exactamente qué se borra y comprobar que no hay
    nada de otra app. En la duda, preguntar a Juan antes de aplicar.

**Ojo en este repo.** Las primeras migraciones traen un volcado de toda la base de entonces, con tablas de otras
apps (`forest_*`, `kkg_*`, `quotes`…): nunca se vuelven a correr enteras. Y `20260101000011_endurecer.sql` cambió el
`search_path` de TODAS las funciones de `public`, también las de otras apps: ese patrón no se repite (regla 2).

### IAM-IGO cobra con Stripe desde aquí: no tocarlo

1. No modificar, borrar ni recrear nada de: el esquema `iamigo`, las funciones `public.iamigo_*`, los trabajos de
   pg_cron cuyo nombre empieza por `iamigo-` ni las funciones de borde `iamigo-stripe-*`.
2. Toda migración que recorra «todas las funciones», tablas o permisos (revoke/grant en bloque, search_path,
   propietarios) debe excluir `nspname = 'iamigo'` y `proname like 'iamigo\_%'`. Comprobar con un SELECT antes de
   aplicarla que no aparece ninguna de IAM-IGO.
3. No mover, borrar ni recrear las extensiones pgcrypto, pg_net ni pg_cron.
4. Nada de `cron.unschedule` en bloque, `delete from cron.job`, `supabase db push` ni `supabase db reset` sobre este
   proyecto.
5. Antes de cualquier limpieza masiva o «empezar de cero», listar exactamente qué se borra y confirmar que no hay
   nada de IAM-IGO.
6. En la duda, preguntar al dueño antes de aplicar.
7. IAM-IGO tiene un vigilante que deshace en un minuto cualquier cambio de permisos sobre sus funciones: si «no se
   queda» un cambio, es por esto. No lo quites.
<!-- supabase-compartido:fin -->
