#!/bin/sh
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
set -e
RAIZ=$(cd "$(dirname "$0")/.." && pwd)
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)
[ -n "$BIN" ] && PATH="$BIN:$PATH"; export PATH
command -v initdb >/dev/null 2>&1 || { echo "Falta postgresql. En Debian/Ubuntu: apt-get install -y postgresql"; exit 1; }
D=/var/tmp/cem-prueba-local
rm -rf "$D"; mkdir -p "$D"
# Postgres no arranca como root: si hace falta, con un usuario aparte.
if [ "$(id -u)" = 0 ]; then
  id pgtest >/dev/null 2>&1 || useradd -m pgtest
  chown -R pgtest "$D"; COMO="su pgtest -c"
else COMO="sh -c"; fi
PUERTO=5440
while (exec 3<>/dev/tcp/127.0.0.1/$PUERTO) 2>/dev/null; do PUERTO=$((PUERTO + 1)); done
$COMO "PATH=$PATH initdb -D $D/datos -U postgres --auth=trust" >"$D/init.log" 2>&1
$COMO "PATH=$PATH pg_ctl -D $D/datos -l $D/pg.log -o '-p $PUERTO -k $D' -w start" >/dev/null
trap '$COMO "PATH=$PATH pg_ctl -D $D/datos -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
P="psql -h $D -p $PUERTO -U postgres -q"
$P -f "$RAIZ/herramientas/andamio-supabase.sql" >/dev/null 2>&1
ERR=0
for f in "$RAIZ"/supabase/migrations/*.sql; do
  case "$f" in *_extensiones.sql) continue ;; esac
  $P -f "$f" >"$D/salida.txt" 2>&1 || true
  E=$(grep -c "ERROR:" "$D/salida.txt" || true)
  if [ "$E" != "0" ]; then echo "✗ $(basename "$f"): $E error(es)"; grep "ERROR:" "$D/salida.txt" | head -3 | sed 's/^/    /'; ERR=$((ERR + E)); fi
done
echo "Migraciones aplicadas: $ERR error(es)"
FALLOS=0
for t in "$@"; do
  echo "── $(basename "$t")"
  if ! psql -h $D -p $PUERTO -U postgres -X -q -v ON_ERROR_STOP=1 -v raiz="$RAIZ" -f "$t" 2>&1 | sed 's/^psql:[^ ]* //; s/^NOTICE:  //' > "$D/prueba.txt"; then :; fi
  cat "$D/prueba.txt" | tail -60
  grep -qE "ERROR|FALLA" "$D/prueba.txt" && FALLOS=$((FALLOS + 1))
done
[ "$ERR" = 0 ] && [ "$FALLOS" = 0 ]
