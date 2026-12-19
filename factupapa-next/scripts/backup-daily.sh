#!/usr/bin/env bash
# Copia diaria de la base de datos de staging (PostgreSQL) con verificación y rotación.
# Se instala como temporizador de systemd (usuario) desde deploy-private-staging.sh.
# Las copias de antes de cada despliegue viven aparte (backups/) y se renuevan en cada subida;
# estas (backups/daily) solo las crea el temporizador, así que cubren días y semanas atrás.
set -Eeuo pipefail

root="${STAGING_ROOT:-${HOME}/staging}"
directory="${BACKUP_DAILY_DIRECTORY:-${root}/backups/daily}"
keep="${BACKUP_DAILY_KEEP:-30}"
project="${COMPOSE_PROJECT_NAME:-factupapa_staging}"
case "${keep}" in ''|*[!0-9]*) echo "BACKUP_DAILY_KEEP no es un número" >&2; exit 1 ;; esac
[ "${keep}" -ge 7 ] || { echo "BACKUP_DAILY_KEEP debe ser 7 o más" >&2; exit 1; }

container="$(docker ps -q --filter "label=com.docker.compose.project=${project}" --filter 'label=com.docker.compose.service=postgres' | head -n 1)"
[ -n "${container}" ] || { echo "No hay contenedor postgres en marcha para ${project}" >&2; exit 1; }

umask 077
mkdir -p "${directory}"
chmod 700 "${directory}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
partial="${directory}/.daily-${stamp}.partial"
final="${directory}/factupapa-daily-${stamp}.dump"
trap 'rm -f "${partial}"' EXIT

docker exec -i "${container}" sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec pg_dump --format=custom --compress=9 --no-password --username "$POSTGRES_USER" --dbname "$POSTGRES_DB"' > "${partial}"
size="$(stat -c '%s' "${partial}")"
[ "${size}" -ge 1000 ] || { echo "Copia incompleta (${size} bytes)" >&2; exit 1; }
# El volcado debe poder leerse entero y contener las tablas principales.
listing="$(docker exec -i "${container}" pg_restore --list < "${partial}")"
for table in invoices purchase_invoices contacts payments; do
  # Here-string en vez de tubería: con "pipefail", grep -q cierra antes y printf muere por SIGPIPE (falso error).
  grep -Eq "TABLE public ${table} " <<< "${listing}" || { echo "Falta la tabla ${table} en la copia" >&2; exit 1; }
done
mv "${partial}" "${final}"
( cd "${directory}" && sha256sum "$(basename "${final}")" > "$(basename "${final}").sha256" )
trap - EXIT

# Rotación: se conservan las ${keep} copias más recientes; nunca se borra la recién creada.
count=0
for file in $(ls -1t "${directory}"/factupapa-daily-*.dump 2>/dev/null); do
  count=$((count + 1))
  if [ "${count}" -gt "${keep}" ]; then rm -f -- "${file}" "${file}.sha256"; fi
done
echo "{\"status\":\"ok\",\"file\":\"$(basename "${final}")\",\"bytes\":${size},\"kept\":$(ls -1 "${directory}"/factupapa-daily-*.dump | wc -l)}"
