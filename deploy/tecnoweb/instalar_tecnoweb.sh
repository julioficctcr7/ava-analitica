#!/usr/bin/env bash
# instalar_tecnoweb.sh - Instala el Proyecto 2 (DEDTE Analytics, Grupo 11 SA) en el servidor de la materia.
#
#   Sitio:  https://www.tecnoweb.org.bo/inf513/grupo11sa/proyecto2
#   BD:     PostgreSQL db.tecnoweb.org.bo / db_grupo11sa / esquema proyecto2
#           (esquema propio para no chocar con las tablas del Proyecto 1, que usa el esquema public)
#
# Se ejecuta EN el servidor (lo llama desplegar_tecnoweb.ps1 por SSH):
#   bash instalar_tecnoweb.sh [~/proyecto2_paquete.tar.gz]      instalacion completa
#   bash instalar_tecnoweb.sh --solo-permisos                    solo vuelve a aplicar los permisos y verifica
#   bash instalar_tecnoweb.sh --solo-verificar                   solo pruebas: sitio, API, BD y sincronizacion con Moodle
#
# Organizacion en el servidor:
#   ~/proyecto2_app            aplicacion Laravel completa (codigo, vendor, .env, storage) FUERA del sitio web
#   <web>/proyecto2            solo la carpeta public/ (index.php, .htaccess, build/, img/)
# La contrasena de la BD la escribe la persona que instala; no se guarda en este script.
set -euo pipefail

GRUPO="grupo11sa"
RUTA_URL="/inf513/${GRUPO}/proyecto2"
URL_SITIO="https://www.tecnoweb.org.bo${RUTA_URL}"
MODO="instalar"
if [ "${1:-}" = "--solo-permisos" ]; then MODO="permisos"; shift; fi
if [ "${1:-}" = "--solo-verificar" ]; then MODO="verificar"; shift; fi
PAQUETE="${1:-$HOME/proyecto2_paquete.tar.gz}"
APP_DIR="${APP_DIR:-$HOME/proyecto2_app}"
DB_HOST="${DB_HOST:-db.tecnoweb.org.bo}"
DB_PORT="${DB_PORT:-5432}"
DB_NAME="${DB_NAME:-db_grupo11sa}"
DB_USER="${DB_USER:-grupo11sa}"
DB_SCHEMA="${DB_SCHEMA:-proyecto2}"
MOODLE_PRUEBA="${MOODLE_PRUEBA:-https://gestorava.duckdns.org/moodle}"
FECHA="$(date +%Y%m%d_%H%M%S)"

paso()  { printf '\n\033[1;34m== %s ==\033[0m\n' "$*"; }
ok()    { printf '   \033[32mOK\033[0m %s\n' "$*"; }
aviso() { printf '   \033[33mAVISO\033[0m %s\n' "$*"; }
falla() { printf '\n\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

# El home del grupo es la carpeta web: el paquete y este script no deben quedar descargables
chmod 600 "$0" 2>/dev/null || true
if [ "$MODO" = "instalar" ]; then
    [ -f "$PAQUETE" ] || falla "No se encontro el paquete $PAQUETE"
    chmod 600 "$PAQUETE"
    trap 'rm -f "$PAQUETE" "$0"' EXIT
else
    trap 'rm -f "$0"' EXIT
fi

# El servidor no llega a su propia IP publica (ni web ni PostgreSQL): las pruebas web van por 127.0.0.1
HOST_WEB="www.tecnoweb.org.bo"
curl_local() {
    local r
    r="$(curl -sk --max-time 30 --resolve "${HOST_WEB}:443:127.0.0.1" --resolve "${HOST_WEB}:80:127.0.0.1" "$@" || true)"
    [ -n "$r" ] || r="$(curl -sk --max-time 30 "$@" || true)"
    printf '%s' "$r"
}

# Version de PHP y usuario con el que corre PHP en el servidor web (archivo temporal en la carpeta publica)
consultar_php_web() {
    PHP_WEB=""; USUARIO_WEB=""; VER_WEB=""; PG_WEB=""
    command -v curl >/dev/null 2>&1 || return 0
    printf '<?php header("Content-Type: text/plain"); echo PHP_VERSION, "|", (function_exists("posix_geteuid") ? posix_getpwuid(posix_geteuid())["name"] : get_current_user()), "|", (extension_loaded("pdo_pgsql") ? "pgsql" : "sin-pgsql");\n' > "$WEB_DIR/_verificar_php.php"
    chmod 644 "$WEB_DIR/_verificar_php.php"
    PHP_WEB="$(curl_local "$URL_SITIO/_verificar_php.php")"
    rm -f "$WEB_DIR/_verificar_php.php"
    if [[ "$PHP_WEB" =~ ^([0-9]+\.[0-9]+\.[0-9]+)[^|]*\|([^|]*)\|(.*)$ ]]; then
        VER_WEB="${BASH_REMATCH[1]}"; USUARIO_WEB="${BASH_REMATCH[2]}"; PG_WEB="${BASH_REMATCH[3]}"
    fi
}

# Permisos de la aplicacion. Si PHP corre como otro usuario (apache), se le da acceso con ACL (setfacl)
# y se quita todo acceso al resto de usuarios del servidor: .env y bootstrap/cache/config.php tienen la contrasena de la BD.
# Solo se tocan archivos propios (los que creo apache en storage quedan protegidos porque nadie mas entra a la carpeta).
asegurar_permisos() {
    local web="$1" yo
    yo="$(id -un)"
    find "$APP_DIR" -user "$yo" -exec chmod u+rwX {} +
    if [ -n "$web" ] && [ "$web" = "$yo" ]; then
        find "$APP_DIR" -user "$yo" -exec chmod go-rwx {} +
        chmod 600 "$APP_DIR/.env"
        ok "PHP corre como $yo: $APP_DIR solo accesible por $yo (700, .env 600)"
        return 0
    fi
    if [ -n "$web" ] && command -v setfacl >/dev/null 2>&1 && setfacl -m "u:${web}:r" "$APP_DIR/.env" 2>/dev/null; then
        find "$APP_DIR" -user "$yo" -exec chmod go-rwx {} +
        chmod 600 "$APP_DIR/.env"
        find "$APP_DIR" -user "$yo" -exec setfacl -m "u:${web}:rX" {} +
        setfacl -m "u:${web}:r" "$APP_DIR/.env"
        find "$APP_DIR/storage" "$APP_DIR/bootstrap/cache" -user "$yo" -exec setfacl -m "u:${web}:rwX,u:${yo}:rwX" {} +
        find "$APP_DIR/storage" "$APP_DIR/bootstrap/cache" -type d -user "$yo" -exec setfacl -d -m "u:${web}:rwX,u:${yo}:rwX" {} +
        ok "permisos con ACL: solo $yo y '$web' pueden entrar a $APP_DIR (.env 600 + lectura para '$web')"
        return 0
    fi
    find "$APP_DIR" -user "$yo" -exec chmod go+rX {} +
    find "$APP_DIR/storage" "$APP_DIR/bootstrap/cache" -user "$yo" -exec chmod a+rwX {} +
    chmod 644 "$APP_DIR/.env"
    aviso "PHP corre como '${web:-desconocido}' y no hay ACL (setfacl): .env queda legible (644) para los usuarios del servidor"
}

# Pagina 200, API 401, contador de visitas (usa la BD) y la carpeta de la app invisible desde la web
verificar_sitio() {
    local c1 c2 c3 v r fallo=0
    command -v curl >/dev/null 2>&1 || { aviso "no hay curl en el servidor; abra $URL_SITIO en el navegador"; return 0; }
    c1="$(curl_local -o /dev/null -w '%{http_code}' "$URL_SITIO/")"
    c2="$(curl_local -o /dev/null -w '%{http_code}' -H 'Accept: application/json' "$URL_SITIO/api/auth/me")"
    v="$(curl_local -X POST -H 'Accept: application/json' -H 'Content-Type: application/json' -d '{"ruta":"/verificacion-instalador"}' "$URL_SITIO/api/visitas/registrar")"
    if [ "$c1" = "200" ]; then ok "pagina principal: HTTP $c1"; else aviso "pagina principal: HTTP $c1 (revise $APP_DIR/storage/logs/laravel.log)"; fallo=1; fi
    if [ "$c2" = "401" ]; then ok "API protegida (/api/auth/me sin token): HTTP $c2"; else aviso "/api/auth/me devolvio HTTP $c2 (se esperaba 401)"; fallo=1; fi
    if grep -q '"visitas"' <<<"$v"; then ok "la aplicacion web lee y escribe en PostgreSQL (contador de visitas)"; else aviso "el contador de visitas no respondio: ${v:0:160}"; fallo=1; fi
    if [ "${APP_EN_WEB:-1}" = 1 ]; then
        URL_APP="${URL_SITIO%/proyecto2}/$(basename "$APP_DIR")"
        for r in ".env" "" "artisan" "storage/logs/laravel.log" "bootstrap/cache/config.php"; do
            c3="$(curl_local -o /dev/null -w '%{http_code}' "$URL_APP/$r")"
            if [ "$c3" = "200" ]; then
                chmod 700 "$APP_DIR"
                falla "$URL_APP/$r es visible desde la web (HTTP 200). Se dejo $APP_DIR en 700; vuelva a ejecutar o mueva la aplicacion (APP_DIR=/otra/ruta)."
            fi
        done
        ok "la carpeta $(basename "$APP_DIR") no se ve desde la web (.env, listado, artisan, logs y config)"
    fi
    # La sincronizacion con Moodle sale DESDE este servidor: se comprueba que llegue al Moodle de pruebas
    local mo
    mo="$(curl -sk -o /dev/null -w '%{http_code}' --max-time 20 "${MOODLE_PRUEBA}/webservice/rest/server.php" || true)"
    if [ "$mo" = "200" ]; then ok "el servidor llega al Moodle de pruebas (${MOODLE_PRUEBA}, Web Services REST)"
    else aviso "el servidor no llega a ${MOODLE_PRUEBA} (HTTP ${mo:-sin respuesta}): la sincronizacion con Moodle no funcionara desde tecnoweb"; fi
    return "$fallo"
}

buscar_web_dir() {
    WEB_DIR=""
    for d in "$HOME/public_html" "$HOME" "/var/www/html/inf513/${GRUPO}" "/var/www/inf513/${GRUPO}" "$HOME/www" "$HOME/html"; do
        if [ -d "$d/proyecto2" ]; then WEB_DIR="$d/proyecto2"; return 0; fi
    done
    return 1
}

# Sincroniza con Moodle desde el propio servidor: prueba real de la integracion REST (cursos, notas, avance)
probar_moodle() {
    local php_cli
    php_cli="$(command -v php8.4 || command -v php8.3 || command -v php)"
    paso "Prueba en vivo: sincronización con Moodle desde tecnoweb"
    if (cd "$APP_DIR" && "$php_cli" artisan dedte:sincronizar); then
        ok "sincronización con Moodle correcta (ver aulas, estado de apertura y estudiantes en riesgo arriba)"
    else
        aviso "la sincronización con Moodle falló: revise el token del entorno y las funciones del servicio en Moodle"
    fi
}

# ---------------------------------------------------------------------------------------------
if [ "$MODO" = "verificar" ]; then
    paso "Verificación del sitio ($URL_SITIO)"
    [ -f "$APP_DIR/.env" ] || falla "No hay una instalación en $APP_DIR"
    verificar_sitio || aviso "revise los avisos de arriba"
    probar_moodle
    printf '\n\033[1;32mVerificación terminada:\033[0m %s\n' "$URL_SITIO"
    exit 0
fi

# ---------------------------------------------------------------------------------------------
if [ "$MODO" = "permisos" ]; then
    paso "Permisos de $APP_DIR"
    [ -f "$APP_DIR/.env" ] || falla "No hay una instalacion en $APP_DIR"
    buscar_web_dir || falla "No se encontro la carpeta publica proyecto2"
    consultar_php_web
    [ -n "$USUARIO_WEB" ] || falla "No se pudo saber con que usuario corre PHP en el servidor web (respuesta: ${PHP_WEB:-vacia}); no se cambian permisos"
    ok "PHP web $VER_WEB corre como '$USUARIO_WEB'"
    asegurar_permisos "$USUARIO_WEB"
    paso "Verificacion"
    if ! verificar_sitio; then
        aviso "algo dejo de responder: se vuelve a los permisos anteriores (644)"
        asegurar_permisos ""
        verificar_sitio || true
        falla "Los permisos con ACL no funcionaron en este servidor; quedo como antes"
    fi
    printf '\n\033[1;32mPermisos listos:\033[0m %s\n' "$URL_SITIO"
    exit 0
fi

# ---------------------------------------------------------------------------------------------
paso "1. PHP de consola (Laravel 13 requiere PHP 8.3 o superior)"
PHP=""
for b in php8.5 php8.4 php8.3 php; do
    if command -v "$b" >/dev/null 2>&1 && "$b" -r 'exit(version_compare(PHP_VERSION, "8.3.0", ">=") ? 0 : 1);'; then
        PHP="$(command -v "$b")"; break
    fi
done
[ -n "$PHP" ] || falla "No hay PHP 8.3+ en consola (php -v: $(php -r 'echo PHP_VERSION;' 2>/dev/null || echo 'sin php')). Pida al docente PHP 8.3 para el grupo."
ok "$PHP ($("$PHP" -r 'echo PHP_VERSION;'))"
MODULOS="$("$PHP" -m)"
for ext in pdo_pgsql mbstring openssl; do
    grep -qix "$ext" <<<"$MODULOS" || falla "Falta la extension PHP '$ext' en consola"
done
for ext in tokenizer xml dom ctype fileinfo curl; do
    grep -qix "$ext" <<<"$MODULOS" || aviso "No se ve la extension '$ext' (puede faltar alguna funcion)"
done
ok "extensiones pdo_pgsql, mbstring y openssl"

# ---------------------------------------------------------------------------------------------
paso "2. Carpeta web del grupo"
if [ -z "${WEB_BASE:-}" ]; then
    # En tecnoweb la carpeta web del grupo es el propio home (/home/grupo11sa tiene practica2..5 y proyecto1)
    for d in "$HOME/public_html" "$HOME" "/var/www/html/inf513/${GRUPO}" "/var/www/inf513/${GRUPO}" "$HOME/www" "$HOME/html"; do
        if [ -d "$d/proyecto1" ] || [ -d "$d/practica2" ] || [ -d "$d/practica3" ]; then WEB_BASE="$d"; break; fi
    done
fi
[ -n "${WEB_BASE:-}" ] || falla "No se encontro la carpeta web del grupo (la que contiene proyecto1 y practica2). Ejecute: WEB_BASE=/ruta bash $0"
[ -w "$WEB_BASE" ] || falla "No hay permiso de escritura en $WEB_BASE"
WEB_DIR="$WEB_BASE/proyecto2"
ok "carpeta web: $WEB_BASE  ->  $URL_SITIO"
case "$APP_DIR/" in
    "$WEB_BASE"/*) APP_EN_WEB=1; aviso "La aplicacion queda dentro de la carpeta web: se protege con permisos 700 y .htaccess (Require all denied)";;
    *) APP_EN_WEB=0;;
esac

# ---------------------------------------------------------------------------------------------
paso "3. Copia de seguridad de una instalacion anterior"
ENV_ANTERIOR=""
# Solo se guarda el respaldo mas reciente, con permisos 700 (la carpeta web es el home)
if [ -d "$APP_DIR" ] || [ -e "$WEB_DIR" ]; then
    rm -rf "${APP_DIR}"_respaldo_* "$HOME"/proyecto2_web_respaldo_*
fi
if [ -d "$APP_DIR" ]; then
    [ -f "$APP_DIR/.env" ] && ENV_ANTERIOR="$(mktemp)" && cp "$APP_DIR/.env" "$ENV_ANTERIOR" && chmod 600 "$ENV_ANTERIOR"
    mv "$APP_DIR" "${APP_DIR}_respaldo_${FECHA}"
    chmod 700 "${APP_DIR}_respaldo_${FECHA}"
    ok "aplicacion anterior -> ${APP_DIR}_respaldo_${FECHA}"
fi
if [ -e "$WEB_DIR" ]; then
    mv "$WEB_DIR" "$HOME/proyecto2_web_respaldo_${FECHA}"
    chmod 700 "$HOME/proyecto2_web_respaldo_${FECHA}"
    ok "carpeta web anterior -> ~/proyecto2_web_respaldo_${FECHA}"
fi
[ -n "$ENV_ANTERIOR" ] || ok "instalacion nueva"

# ---------------------------------------------------------------------------------------------
paso "4. Descomprimir la aplicacion en $APP_DIR"
mkdir -p "$APP_DIR"
tar -xzf "$PAQUETE" -C "$APP_DIR"
[ -f "$APP_DIR/artisan" ] && [ -f "$APP_DIR/vendor/autoload.php" ] || falla "El paquete no tiene artisan o vendor/"
mkdir -p "$APP_DIR"/storage/{logs,app/public,framework/{cache/data,sessions,views,testing}} "$APP_DIR/bootstrap/cache"
if [ "$APP_EN_WEB" = 1 ]; then
    printf 'Require all denied\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n' > "$APP_DIR/.htaccess"
fi
ok "$(du -sh "$APP_DIR" | cut -f1) descomprimidos"

# ---------------------------------------------------------------------------------------------
paso "5. Publicar la carpeta public/ en $WEB_DIR"
mkdir -p "$WEB_DIR"
cp -R "$APP_DIR/public/." "$WEB_DIR/"
cat > "$WEB_DIR/index.php" <<PHP
<?php
// Front controller publicado en ${RUTA_URL}.
// La aplicacion Laravel vive fuera del sitio web, en ${APP_DIR}.
use Illuminate\Foundation\Application;
use Illuminate\Http\Request;

define('LARAVEL_START', microtime(true));
\$base = '${APP_DIR}';
if (file_exists(\$maintenance = \$base.'/storage/framework/maintenance.php')) {
    require \$maintenance;
}
require \$base.'/vendor/autoload.php';
/** @var Application \$app */
\$app = require_once \$base.'/bootstrap/app.php';
\$app->usePublicPath(__DIR__);
\$app->handleRequest(Request::capture());
PHP
# RewriteBase: la carpeta se publica bajo /inf513/grupo11sa/proyecto2
sed -i "s#^\(\s*\)RewriteEngine On#\1RewriteEngine On\n\1RewriteBase ${RUTA_URL}/#" "$WEB_DIR/.htaccess"
ok "index.php y .htaccess (RewriteBase ${RUTA_URL}/)"

# PHP que usa el servidor web (puede ser distinto del de consola)
consultar_php_web
if [ -n "$VER_WEB" ]; then
    "$PHP" -r "exit(version_compare('$VER_WEB', '8.3.0', '>=') ? 0 : 1);" \
        || falla "El servidor web usa PHP $VER_WEB y Laravel 13 necesita 8.3+. Pida al docente PHP 8.3 para /inf513/${GRUPO}."
    [ "$PG_WEB" = "pgsql" ] || falla "El PHP del servidor web no tiene pdo_pgsql"
    ok "PHP web $VER_WEB (usuario del proceso: $USUARIO_WEB)"
else
    aviso "No se pudo consultar el PHP del servidor web (respuesta: ${PHP_WEB:-vacia}). Se continua."
fi

# ---------------------------------------------------------------------------------------------
paso "6. Archivo .env"
if [ -n "$ENV_ANTERIOR" ]; then
    cp "$ENV_ANTERIOR" "$APP_DIR/.env"; rm -f "$ENV_ANTERIOR"
    ok "se reutiliza el .env de la instalacion anterior"
else
    printf '   Contrasena de PostgreSQL para %s@%s/%s: ' "$DB_USER" "$DB_HOST" "$DB_NAME"
    IFS= read -rs DB_PASS; echo
    [ -n "$DB_PASS" ] || falla "La contrasena no puede quedar vacia"
    DB_PASS_ENV="$(printf '%s' "$DB_PASS" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\$/\\$/g')"
    cat > "$APP_DIR/.env" <<ENV
APP_NAME="DEDTE Analytics"
APP_ENV=production
APP_KEY=
APP_DEBUG=false
APP_URL=${URL_SITIO}
APP_LOCALE=es
APP_FALLBACK_LOCALE=es
APP_FAKER_LOCALE=es_ES
BCRYPT_ROUNDS=12

LOG_CHANNEL=single
LOG_LEVEL=warning

DB_CONNECTION=pgsql
DB_HOST=${DB_HOST}
DB_PORT=${DB_PORT}
DB_DATABASE=${DB_NAME}
DB_USERNAME=${DB_USER}
DB_PASSWORD="${DB_PASS_ENV}"
DB_SEARCH_PATH=${DB_SCHEMA}

SESSION_DRIVER=file
SESSION_LIFETIME=120
SESSION_PATH=${RUTA_URL}
CACHE_STORE=file
QUEUE_CONNECTION=sync
FILESYSTEM_DISK=local
BROADCAST_CONNECTION=log
MAIL_MAILER=log
VITE_APP_NAME="DEDTE Analytics"
ENV
    unset DB_PASS DB_PASS_ENV
    ok ".env creado (APP_URL=${URL_SITIO}, esquema ${DB_SCHEMA})"
fi

# ---------------------------------------------------------------------------------------------
paso "7. Permisos"
asegurar_permisos "$USUARIO_WEB"
chmod -R go+rX "$WEB_DIR"

cd "$APP_DIR"
# ---------------------------------------------------------------------------------------------
paso "8. Clave de la aplicacion"
if ! grep -q '^APP_KEY=base64:' .env; then
    "$PHP" artisan key:generate --force --no-interaction >/dev/null
    ok "APP_KEY generada"
else
    ok "APP_KEY existente"
fi
"$PHP" artisan config:clear >/dev/null

# ---------------------------------------------------------------------------------------------
paso "9. Base de datos ($DB_NAME / esquema $DB_SCHEMA)"
# Desde el propio servidor el puerto publico 5432 rechaza la conexion: se prueba 127.0.0.1, el socket local y el nombre publico
CANDIDATOS="127.0.0.1 /var/run/postgresql localhost ${DB_HOST}"
DB_OK=""; AUTH_FALLO=0
probar_bd() {
    local h salida err
    for h in $CANDIDATOS; do
        sed -i "s#^DB_HOST=.*#DB_HOST=${h}#" "$APP_DIR/.env"
        salida="$("$PHP" artisan tinker --execute="DB::statement('CREATE SCHEMA IF NOT EXISTS \"${DB_SCHEMA}\"'); echo 'CONEXION_OK';" 2>&1 || true)"
        if grep -q CONEXION_OK <<<"$salida"; then DB_OK="$h"; return 0; fi
        if grep -qi 'password authentication failed' <<<"$salida"; then AUTH_FALLO=1; fi
        err="$(grep -m1 -oE 'SQLSTATE\[[^]]*\][^(]{0,140}' <<<"$salida" || printf '%s' "${salida:0:160}")"
        aviso "sin conexion por $h: $err"
    done
    return 1
}
if ! probar_bd; then
    [ "$AUTH_FALLO" = 1 ] || falla "No se pudo conectar a PostgreSQL desde el servidor (ver avisos de arriba)"
    printf '   PostgreSQL no acepto la contrasena. Escribala de nuevo: '
    IFS= read -rs NUEVA_CLAVE; echo
    [ -n "$NUEVA_CLAVE" ] || falla "La contrasena no puede quedar vacia"
    NUEVA_CLAVE="$NUEVA_CLAVE" "$PHP" -r '$f = $argv[1]; $v = addcslashes(getenv("NUEVA_CLAVE"), "\\\"\$");
        file_put_contents($f, preg_replace_callback("/^DB_PASSWORD=.*$/m", fn () => "DB_PASSWORD=\"" . $v . "\"", file_get_contents($f)));' "$APP_DIR/.env"
    unset NUEVA_CLAVE
    AUTH_FALLO=0
    probar_bd || falla "Tampoco conecto con la nueva contrasena (ver avisos de arriba)"
fi
ok "conexion a PostgreSQL por $DB_OK; esquema $DB_SCHEMA listo"
"$PHP" artisan migrate --force --no-interaction
ROLES="$("$PHP" artisan tinker --execute="echo DB::table('roles')->count();" 2>/dev/null | tail -n1 | tr -dc '0-9' || true)"
if [ "${ROLES:-0}" = "0" ]; then
    "$PHP" artisan db:seed --class=DedteSeeder --force --no-interaction
    ok "datos iniciales cargados (roles, permisos, menu, usuarios de demostracion)"
else
    ok "la BD ya tenia datos ($ROLES roles): no se vuelve a sembrar"
fi

# ---------------------------------------------------------------------------------------------
paso "10. Cache de configuracion y rutas"
"$PHP" artisan config:cache >/dev/null
"$PHP" artisan route:cache >/dev/null
"$PHP" artisan view:cache >/dev/null
# Los caches los crea la consola (config.php lleva la contrasena de la BD): se vuelven a aplicar los permisos
asegurar_permisos "$USUARIO_WEB"

# ---------------------------------------------------------------------------------------------
paso "11. Verificacion"
verificar_sitio || aviso "revise los avisos de arriba"
probar_moodle

printf '\n\033[1;32mInstalacion terminada:\033[0m %s\n' "$URL_SITIO"
printf 'Aplicacion: %s   Registros: %s/storage/logs/laravel.log\n' "$APP_DIR" "$APP_DIR"
