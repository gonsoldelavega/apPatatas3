#!/usr/bin/env bash
# Sube (cifradas) las copias a un almacenamiento externo: último volcado de la base de datos y,
# una vez por semana, los documentos (MinIO). Si offsite-setup.sh no se ha ejecutado, no hace nada.
set -Eeuo pipefail
root="${STAGING_ROOT:-${HOME}/staging}"
conf="${RCLONE_CONFIG:-${HOME}/.config/factupapa/rclone.conf}"
export PATH="${HOME}/bin:${PATH}" RCLONE_CONFIG="${conf}"
keep_days="${OFFSITE_KEEP_DAYS:-60}"
project="${COMPOSE_PROJECT_NAME:-factupapa_staging}"
status="${root}/offsite-status.json"
[ -f "${conf}" ] || { echo "Copias externas sin configurar (ejecuta offsite-setup.sh)"; exit 0; }
command -v rclone >/dev/null || { echo "Falta rclone" >&2; exit 1; }
fail() { printf '{"at":"%s","status":"error","detail":"%s"}\n' "$(date -u +%FT%TZ)" "$1" > "${status}"; echo "ERROR: $1" >&2; exit 1; }

dump="$(ls -1t "${root}"/backups/daily/factupapa-daily-*.dump 2>/dev/null | head -n 1 || true)"
[ -n "${dump}" ] || fail "no hay volcado diario que subir"
age=$(( ( $(date +%s) - $(stat -c %Y "${dump}") ) / 3600 ))
[ "${age}" -le 30 ] || fail "el último volcado tiene ${age} h; la copia local falló"
# "copy" a una carpeta (no "copyto"): con R2 + cifrado, copyto falla al comprobar si el destino ya es un archivo.
rclone copy --checksum "${dump}" offsite:db/
rclone copy "${dump}.sha256" offsite:db/
size_local="$(stat -c %s "${dump}")"
size_remote="$(rclone lsjson --files-only --include "$(basename "${dump}")" offsite:db | grep -o '"Size":[0-9]*' | head -n 1 | cut -d: -f2)"
# El tamaño cifrado difiere del local; basta comprobar que existe y no está vacío.
[ "${size_remote:-0}" -gt 1000 ] || fail "la copia remota no se ve correcta"

docs="no_toca"
if [ "$(date +%u)" = "7" ] || [ "${OFFSITE_FORCE_DOCS:-0}" = "1" ]; then
  minio="$(docker ps -q --filter "label=com.docker.compose.project=${project}" --filter 'label=com.docker.compose.service=minio' | head -n 1)"
  if [ -n "${minio}" ]; then
    docker cp "${minio}:/data" - | gzip -6 | rclone rcat "offsite:docs/factupapa-docs-$(date -u +%Y%m%d).tar.gz" || fail "falló la copia de documentos"
    docs=ok
  else docs="sin_minio"; fi
fi
rclone delete offsite:db --min-age "${keep_days}d" || true
rclone delete offsite:docs --min-age "$((keep_days * 2))d" || true
printf '{"at":"%s","status":"ok","db":"%s","db_bytes":%s,"docs":"%s"}\n' "$(date -u +%FT%TZ)" "$(basename "${dump}")" "${size_local}" "${docs}" > "${status}"
echo "copia externa OK: $(basename "${dump}") (documentos: ${docs})"
