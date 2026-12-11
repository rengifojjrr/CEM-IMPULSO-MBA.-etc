#!/usr/bin/env bash
# Seguridad, punto 14: la copia se saca, se restaura y se comprueba, y el
# simulacro se da cuenta cuando la copia está mal.
# ═══════════════════════════════════════════════════════════════════════════
#   pruebas/respaldo-simulacro.sh
#
# Todo en local, sin tocar la base de verdad: una base desechable hace de
# «producción», con datos de ejemplo (incluidos acentos, comillas, saltos de
# línea, jsonb y fechas, que es donde una copia en CSV se rompe). Se le saca
# la copia con herramientas/respaldo-sacar.sh y se restaura con
# herramientas/respaldo-probar.sh. Después se estropea la copia de dos
# maneras —una fila de menos y un valor cambiado— y el simulacro tiene que
# fallar las dos veces.
set -uo pipefail
RAIZ=$(cd "$(dirname "$0")/.." && pwd)
. "$RAIZ/herramientas/pg-local.sh"
ORIGEN=/var/tmp/cem-origen-respaldo
COPIA=$(mktemp -d)
trap 'pg_local_bajar "$ORIGEN"; rm -rf "$COPIA"' EXIT
FALLOS=0
ok() { if [ "$1" = 0 ]; then echo "✓ $2"; else echo "✗ $2"; FALLOS=$((FALLOS + 1)); fi; }

pg_local_levantar "$ORIGEN" >/dev/null
[ "$PG_ERR" = 0 ] || { echo "✗ la base de «producción» no se construyó ($PG_ERR errores)"; exit 1; }
psql "$PG_URL" -X -q -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000000a', 'ana@example.com'),
  ('b0000000-0000-4000-8000-00000000000b', 'beto@example.com');
insert into cem_profiles (id, nombre, apellido, email, rol, activo) values
  ('a0000000-0000-4000-8000-00000000000a', 'Ána María', 'O''Neill', 'ana@example.com', 'estudiante', true),
  ('b0000000-0000-4000-8000-00000000000b', 'Beto, "el Grande"', E'Pérez\nSegunda línea', 'beto@example.com', 'estudiante', true)
on conflict (id) do update set nombre = excluded.nombre, apellido = excluded.apellido, email = excluded.email;
insert into cem_courses (id, nombre, descripcion) values
  ('d0000000-0000-4000-8000-00000000000d', 'MBA Ejecutivo', E'Con comas, "comillas" y\nun salto de línea; y un \\ suelto');
insert into cem_certificates (profile_id, course_id, codigo, titulo, emitido_en, datos) values
  ('b0000000-0000-4000-8000-00000000000b', 'd0000000-0000-4000-8000-00000000000d', 'CEM-PRUEBA-001', 'Diploma',
   '2026-11-30 18:45:12.123456-04', '{"nota": 19.5, "lista": [1, "dos", null], "texto": "a\"b"}'),
  ('a0000000-0000-4000-8000-00000000000a', null, 'CEM-PRUEBA-002', 'Constancia', now(), '{}');
insert into cert_certificates (id, estado, datos) values
  ('e0000000-0000-4000-8000-00000000000e', 'vigente', '{"Nombre":"Beto Pérez","cedula":"22.222.222"}');
SQL

CEM_DB_URL="$PG_URL" "$RAIZ/herramientas/respaldo-sacar.sh" "$COPIA" > "$COPIA.log" 2>&1
ok $? "la copia se saca ($(tail -1 "$COPIA.log"))"
grep -q '^cem_profiles,2,' "$COPIA/manifiesto.csv"; ok $? "el manifiesto cuenta las filas de cada tabla"
grep -q 'example.com' "$COPIA.log"; [ $? = 1 ]; ok $? "lo que imprime no lleva datos"
rm -f "$COPIA.log"

"$RAIZ/herramientas/respaldo-probar.sh" "$COPIA" > "$COPIA.log" 2>&1; R=$?
grep -q 'idénticas a la copia' "$COPIA.log" && [ $R = 0 ]
ok $? "restaurada en una base nueva: todas las tablas idénticas a la copia"
grep -q '✓ la verificación pública de un certificado del generador' "$COPIA.log" \
  && grep -q '✓ la verificación pública de un certificado de la plataforma' "$COPIA.log"
ok $? "y la verificación pública de certificados funciona con los datos restaurados"
[ $R = 0 ] || sed "s/^/    /" "$COPIA.log"

# Una fila de menos.
cp "$COPIA/cem_certificates.csv" "$COPIA/bien.csv"
python3 - "$COPIA/cem_certificates.csv" <<'PY'
import csv, sys
p = sys.argv[1]
filas = list(csv.reader(open(p, newline='', encoding='utf-8')))
csv.writer(open(p, 'w', newline='', encoding='utf-8')).writerows(filas[:-1])
PY
"$RAIZ/herramientas/respaldo-probar.sh" "$COPIA" > "$COPIA.log" 2>&1; R=$?
grep -q 'FALLA: cem_certificates — en la copia 2 filas, restauradas 1' "$COPIA.log" && [ $R != 0 ]
ok $? "si a la copia le falta una fila, el simulacro falla y dice en qué tabla"

# Las mismas filas, pero un valor cambiado.
sed 's/Diploma/Diplomo/' "$COPIA/bien.csv" > "$COPIA/cem_certificates.csv"
"$RAIZ/herramientas/respaldo-probar.sh" "$COPIA" > "$COPIA.log" 2>&1; R=$?
grep -q 'las mismas filas, pero con otro contenido' "$COPIA.log" && [ $R != 0 ]
ok $? "si a la copia le cambia un valor, el simulacro falla (la huella no coincide)"
grep -q 'Beto\|example.com\|Diplom' "$COPIA.log"; [ $? = 1 ]
ok $? "y al fallar, tampoco imprime datos"
rm -f "$COPIA.log"

echo "$FALLOS fallo(s)"
exit $((FALLOS > 0))
