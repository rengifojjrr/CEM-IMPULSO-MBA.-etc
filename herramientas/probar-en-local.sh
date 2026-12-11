#!/usr/bin/env bash
# Una base local desechable con todas las migraciones, y las pruebas que se le pasen.
# ═══════════════════════════════════════════════════════════════════════════
# Las pruebas de seguridad no se corren contra la base de verdad: aquí se crean
# cuentas, se prueban permisos y se intenta lo que no debería dejarse hacer.
#
#   herramientas/probar-en-local.sh pruebas/sql/seguridad-acceso.sql [más.sql…]
#
# Necesita postgresql (initdb, pg_ctl, psql). Levanta un Postgres vacío en un
# directorio temporal, le pone el andamio de Supabase, aplica las migraciones
# en orden, corre cada archivo con ON_ERROR_STOP y lo borra todo al terminar.
# (Cómo se levanta está en herramientas/pg-local.sh.)
set -e
RAIZ=$(cd "$(dirname "$0")/.." && pwd)
. "$RAIZ/herramientas/pg-local.sh"
D=${CEM_LOCAL_DIR:-/var/tmp/cem-prueba-local}
trap 'pg_local_bajar "$D"' EXIT
pg_local_levantar "$D"
echo "Migraciones aplicadas: $PG_ERR error(es)"
FALLOS=0
for t in "$@"; do
  echo "── $(basename "$t")"
  if ! psql "$PG_URL" -X -q -v ON_ERROR_STOP=1 -v raiz="$RAIZ" -f "$t" 2>&1 | sed 's/^psql:[^ ]* //; s/^NOTICE:  //' > "$D/prueba.txt"; then :; fi
  cat "$D/prueba.txt" | tail -60
  grep -qE "ERROR|FALLA" "$D/prueba.txt" && FALLOS=$((FALLOS + 1))
done
[ "$PG_ERR" = 0 ] && [ "$FALLOS" = 0 ]
