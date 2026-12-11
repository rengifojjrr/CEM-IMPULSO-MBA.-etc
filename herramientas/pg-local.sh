# Un Postgres desechable con el andamio de Supabase y todas las migraciones.
# ═══════════════════════════════════════════════════════════════════════════
# No se ejecuta: se carga con «. herramientas/pg-local.sh» desde otro script,
# que antes pone RAIZ (la raíz del repositorio).
#
#   pg_local_levantar <carpeta>   levanta uno en esa carpeta y deja:
#                                   PG_URL  cadena de conexión (por socket)
#                                   PG_ERR  cuántos errores dieron las migraciones
#   pg_local_bajar <carpeta>      lo para y borra la carpeta
#
# Se pueden levantar varios a la vez, cada uno en su carpeta y su puerto: el
# simulacro de respaldo usa uno como «producción» y otro para restaurar.
# Necesita bash (para buscar un puerto libre) y postgresql (initdb, pg_ctl, psql).

BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)
[ -n "$BIN" ] && PATH="$BIN:$PATH"; export PATH
command -v initdb >/dev/null 2>&1 || { echo "Falta postgresql. En Debian/Ubuntu: apt-get install -y postgresql"; exit 1; }
# Postgres no arranca como root: si hace falta, con un usuario aparte.
if [ "$(id -u)" = 0 ]; then
  id pgtest >/dev/null 2>&1 || useradd -m pgtest
  PG_COMO="su pgtest -c"
else PG_COMO="sh -c"; fi

pg_local_levantar() {
  _d=$1
  rm -rf "$_d"; mkdir -p "$_d"
  [ "$(id -u)" = 0 ] && chown -R pgtest "$_d"
  _p=5440
  while (exec 3<>/dev/tcp/127.0.0.1/$_p) 2>/dev/null; do _p=$((_p + 1)); done
  $PG_COMO "PATH=$PATH initdb -D $_d/datos -U postgres --auth=trust" >"$_d/init.log" 2>&1
  $PG_COMO "PATH=$PATH pg_ctl -D $_d/datos -l $_d/pg.log -o '-p $_p -k $_d' -w start" >/dev/null
  PG_URL="host=$_d port=$_p user=postgres dbname=postgres"
  psql "$PG_URL" -q -f "$RAIZ/herramientas/andamio-supabase.sql" >/dev/null 2>&1
  PG_ERR=0
  for _f in "$RAIZ"/supabase/migrations/*.sql; do
    case "$_f" in *_extensiones.sql) continue ;; esac
    psql "$PG_URL" -q -f "$_f" >"$_d/salida.txt" 2>&1 || true
    _e=$(grep -c "ERROR:" "$_d/salida.txt" || true)
    if [ "$_e" != "0" ]; then
      echo "✗ $(basename "$_f"): $_e error(es)"
      grep "ERROR:" "$_d/salida.txt" | head -3 | sed 's/^/    /'
      PG_ERR=$((PG_ERR + _e))
    fi
  done
}

pg_local_bajar() {
  [ -d "$1/datos" ] && $PG_COMO "PATH=$PATH pg_ctl -D $1/datos -m immediate stop" >/dev/null 2>&1 || true
  rm -rf "$1"
}
