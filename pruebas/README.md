# Pruebas de la plataforma CEM

Las pruebas que verifican los flujos que **no pueden romperse** —los que mueven
dinero, los que ponen notas y los que deciden quién puede hacer qué— viven aquí,
dentro del repositorio. Antes se escribían fuera y se perdían con cada sesión.

> **Sin cuentas ni base de verdad:** las pruebas de `simuladas/` sirven el
> repositorio y contestan ellas mismas a Supabase y a Stripe. Se corren con
> `node pruebas/simuladas/correr.mjs`; ver [su README](simuladas/README.md).

## Cómo correrlas

```bash
cd pruebas
npm install          # sólo la primera vez
npm test             # todas
npm test -- cobranza # sólo las que coincidan con ese nombre
```

Las pruebas abren un navegador de verdad, entran con las cuentas de prueba y
comprueban lo que ve una persona. No se burla nada: si una pantalla no carga o
la base rechaza algo que debería permitir, la prueba falla.

## Qué hace falta

- **Node 20 o superior.**
- **Un servidor estático** sirviendo la raíz del repositorio. El script lo
  levanta solo en el puerto 8125 si no lo encuentra corriendo.
- **Chromium.** Se usa el que traiga Playwright (`npx playwright install
  chromium` la primera vez), o el que indique `CEM_CHROMIUM`.
- **Las cuentas de prueba** creadas en la base: `admin@`, `coordinador@`,
  `profesor@`, `cobranza@`, `estudiante@` y `auditor@` en `cem.demo`, todas con
  la contraseña que indique `CEM_PASS`. No hay contraseña por omisión: el
  repositorio es público, y una escrita aquí la podría usar cualquiera.

Variables opcionales:

| Variable | Para qué | Por omisión |
|---|---|---|
| `CEM_BASE` | dónde está servido el sitio | `http://localhost:8125` |
| `CEM_PASS` | contraseña de las cuentas de prueba | ninguna: hace falta |
| `CEM_CHROMIUM` | ruta a un Chromium concreto | el de Playwright |
| `CEM_PROXY` | proxy de salida, si hace falta | ninguno |
| `CEM_SERVICE_KEY` | clave de servicio, sólo para sembrar datos | ninguna |

`CEM_SERVICE_KEY` **nunca** se escribe en un archivo del repositorio. Sin ella
las pruebas que necesitan sembrar algo se saltan ese paso y lo dicen.

## Qué cubre cada archivo

| Archivo | Qué protege |
|---|---|
| `casos/acceso.mjs` | entrar, recuperar la contraseña, sesión vencida, avisos |
| `casos/dinero.mjs` | reportar un pago, verificarlo, estado de cuenta, recibo, cartera |
| `casos/roles.mjs` | qué puede y qué no puede cada rol, contra la base |
| `casos/academico.mjs` | perfil, congelamiento, requisitos antes de certificar |
| `casos/docente.mjs` | aula, asistencia y resumen del grupo |
| `casos/certificados.mjs` | el generador compartido y la generación de un lote |
| `casos/simplificar.mjs` | que la plataforma siga siendo simple: tablas legibles en el teléfono, un solo buscador, columnas a elegir, indicadores que explican qué cuentan y ningún valor crudo de la base |

Esos siete son el núcleo. Con todo lo que se fue añadiendo (público, puertas,
gamificación, pre-registro, certificados, asistente, mensajería…) hoy son
**32 archivos y 916 comprobaciones** (`grep -o "comprobar(" casos/*.mjs | wc -l`).
Ese número es la referencia: si baja, algo se dejó de comprobar.

Y hay que decirlo claro: **no corren solas todavía**. Necesitan las cuentas
`@pruebas.local` sembradas, `CEM_PASS` como secreto del repositorio y
`CORRER_PRUEBAS_E2E=si` en la acción de GitHub. Hasta que eso se haga, pasan
sólo cuando alguien las corre a mano con las cuentas puestas.

`simplificar.mjs` es distinto de los demás: no comprueba que algo funcione,
sino que siga siendo fácil de usar. Son las cosas que se rompen sin que nadie
lo note —nada falla, sólo vuelve a costar más trabajo— y por eso hacen falta
pruebas que las vigilen.

## Cuando una prueba falla

El resultado dice qué se esperaba en castellano, no un `expected true to be
false`. Si falla, léela: el mensaje está escrito para que se entienda sin abrir
el código.
