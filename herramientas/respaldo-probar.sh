#!/usr/bin/env bash
# El simulacro de restauración de una copia sacada con respaldo-sacar.sh.
# ═══════════════════════════════════════════════════════════════════════════
#   herramientas/respaldo-probar.sh <carpeta de la copia>
#
# Levanta una base desechable desde las migraciones del repositorio (el molde),
# le mete los datos de la copia y comprueba que cada tabla quedó idéntica y que
# la verificación pública de certificados funciona con ellos. Sale con error si
# algo no cuadra. Ver herramientas/restaurar-respaldo.sql.
#
# Lo que imprime no lleva datos: en GitHub los registros son públicos. Si
# Postgres se queja de un valor, el valor se tapa.
set -uo pipefail
RAIZ=$(cd "$(dirname "$0")/.." && pwd)
C=$(cd "${1:?Uso: herramientas/respaldo-probar.sh <carpeta de la copia>}" && pwd)
[ -f "$C/restaurar.sql" ] && [ -f "$C/manifiesto.csv" ] || { echo "En $C no hay una copia (faltan restaurar.sql o manifiesto.csv)."; exit 1; }
SALIDA=$(mktemp)
CEM_RESPALDO="$C" CEM_LOCAL_DIR="${CEM_LOCAL_DIR:-/var/tmp/cem-simulacro}" \
  "$RAIZ/herramientas/probar-en-local.sh" "$RAIZ/herramientas/restaurar-respaldo.sql" > "$SALIDA" 2>&1
ESTADO=$?
tapar() { sed -E "s/'[^']*'/'…'/g; s/\"[^\"]*\"/\"…\"/g" "$SALIDA" | grep -v '^CONTEXT'; }
tapar | grep -E '^(✓|✗|·|── |Migraciones|ERROR|WARNING|FALLA)'
# Si falló antes de llegar a decir nada reconocible, las últimas líneas.
if [ $ESTADO != 0 ] && ! tapar | grep -qE '^(✗|ERROR|WARNING|FALLA)'; then tapar | tail -5; fi
rm -f "$SALIDA"
exit $ESTADO
