#!/usr/bin/env bash
# Saca una copia de los datos de esta app: las tablas cem_*, cert_* y pm_*.
# ═══════════════════════════════════════════════════════════════════════════
#   CEM_DB_URL='postgresql://…' herramientas/respaldo-sacar.sh <carpeta>
#
# CEM_DB_URL es la cadena de conexión de la base (en Supabase: Connect →
# «Session pooler»; la directa no funciona desde GitHub, que no tiene IPv6).
# Va siempre por variable de entorno, nunca escrita en un archivo.
#
# Deja en la carpeta, sacado todo dentro de UNA transacción de sólo lectura
# (una foto coherente, no tablas de momentos distintos):
#   <tabla>.csv      los datos, con las columnas en un orden fijo
#   manifiesto.csv   tabla, filas y una huella (md5) de su contenido
#   restaurar.sql    lo que herramientas/respaldo-probar.sh usa para restaurarla
#
# Sólo lo de esta app: la base es compartida con otras, y ni sus tablas ni las
# cuentas (auth.users, que es de todas) entran aquí. No escribe nada en la base.
# No imprime ningún dato: sólo cuántas tablas y filas.
set -euo pipefail
: "${CEM_DB_URL:?Falta CEM_DB_URL: la cadena de conexión de la base (Session pooler)}"
SALIDA=${1:?Uso: herramientas/respaldo-sacar.sh <carpeta>}
mkdir -p "$SALIDA"; SALIDA=$(cd "$SALIDA" && pwd)
cd "$SALIDA"

# Las tablas de esta app y sus columnas (sin las calculadas, que no se copian:
# la base las vuelve a calcular). Filtrado por el prefijo, comprobado aquí.
psql "$CEM_DB_URL" -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -c "
  select c.relname, string_agg(quote_ident(a.attname), ',' order by a.attnum)
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
  where n.nspname = 'public' and c.relkind = 'r' and not c.relispartition
    and (c.relname like 'cem\_%' or c.relname like 'cert\_%' or c.relname like 'pm\_%')
  group by c.relname order by c.relname" > columnas.txt
[ -s columnas.txt ] || { echo "No se encontró ninguna tabla cem_*, cert_* ni pm_*: ¿es la base correcta?"; exit 1; }
if grep -vqE '^(cem|cert|pm)_[a-z0-9_]+\|' columnas.txt; then echo "Un nombre de tabla inesperado en la lista: no se sigue."; exit 1; fi

# Las mismas reglas de formato aquí y al restaurar: si no, la misma fila se
# escribe distinta (otra zona horaria, otro formato de fecha) y la huella no
# coincidiría aunque los datos sí.
FORMATO="set timezone = 'UTC'; set datestyle = 'ISO, YMD'; set intervalstyle = 'postgres'; set extra_float_digits = 1;"
# La huella de una tabla: sus filas como texto, ordenadas byte a byte (collate
# "C": no depende del idioma de cada servidor), y el md5 del conjunto.
huellas() {
  local primera=1
  while IFS='|' read -r t cols; do
    [ $primera = 1 ] || printf ' union all '
    primera=0
    printf "select '%s', count(*), md5(coalesce(string_agg(r, E'\\\\n' order by r collate \"C\"), '')) from (select row(%s)::text r from public.%s) x" "$t" "$cols" "$t"
  done < columnas.txt
}

{
  echo '\set ON_ERROR_STOP on'
  echo "$FORMATO"
  echo 'begin isolation level repeatable read read only;'
  while IFS='|' read -r t cols; do
    echo "\\copy (select $cols from public.$t) to '$t.csv' with (format csv)"
  done < columnas.txt
  echo "\\copy ($(huellas)) to 'manifiesto.csv' with (format csv)"
  echo 'commit;'
} > sacar.sql
psql "$CEM_DB_URL" -X -q -f sacar.sql >/dev/null
rm -f sacar.sql

# Lo que hará falta para restaurarla. Sólo se usa dentro de la base desechable
# (herramientas/restaurar-respaldo.sql se niega a correr contra otra).
{
  printf 'truncate %s restart identity cascade;\n' "$(cut -d'|' -f1 columnas.txt | sed 's/^/public./' | paste -sd, -)"
  while IFS='|' read -r t cols; do
    echo "\\copy public.$t ($cols) from '$t.csv' with (format csv)"
  done < columnas.txt
  echo 'create temp table copia_manifiesto (tabla text, filas bigint, huella text);'
  echo "\\copy copia_manifiesto from 'manifiesto.csv' with (format csv)"
  echo "create temp table local_manifiesto (tabla text, filas bigint, huella text);"
  echo "insert into local_manifiesto $(huellas);"
} > restaurar.sql

echo "Copia sacada: $(wc -l < columnas.txt | tr -d ' ') tablas, $(awk -F, '{s+=$2} END {print s+0}' manifiesto.csv) filas."
