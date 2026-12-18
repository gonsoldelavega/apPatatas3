#!/usr/bin/env bash
# Mantenimiento diario del VPS (usuario rootless "factupapa"). Determinista, sin IA, sin secretos.
# Hace SOLO esto: borra pilas de auditoría/CI abandonadas, imágenes y caché de build sin uso,
# y deja un estado en ${STAGING_ROOT}/maintenance-status.json. Nunca toca factupapa_staging.
# Uso: vps-maintenance.sh [--dry-run]
set -Eeuo pipefail
dry=0; [ "${1:-}" = "--dry-run" ] && dry=1
root="${STAGING_ROOT:-${HOME}/staging}"
max_age_hours="${MAINTENANCE_STALE_HOURS:-3}"
image_age_hours="${MAINTENANCE_IMAGE_HOURS:-72}"
log() { printf '[%s] %s\n' "$(date -u +%FT%TZ)" "$*"; }
run() { if [ "${dry}" = 1 ]; then log "DRY-RUN: $*"; else "$@"; fi; }

disk_used() { df -P "${HOME}" | awk 'NR==2{gsub("%","",$5); print $5}'; }
before="$(disk_used)"
removed=0

# 1) Pilas de auditoría/CI abandonadas: solo proyectos factupapa_audit_* o factupapa_ci_* cuyo
#    contenedor más antiguo lleva más de N horas creado (una auditoría sana dura ~25 min).
now="$(date +%s)"
projects="$(docker ps -a --format '{{.Label "com.docker.compose.project"}}' 2>/dev/null | sort -u | grep -E '^factupapa_(audit|ci)_' || true)"
for project in ${projects}; do
  [ "${project}" = "factupapa_staging" ] && continue
  oldest="$(docker ps -a --filter "label=com.docker.compose.project=${project}" --format '{{.CreatedAt}}' | while read -r d; do date -d "${d% [A-Z]*}" +%s 2>/dev/null || true; done | sort -n | head -n 1)"
  [ -n "${oldest}" ] || continue
  age=$(( (now - oldest) / 3600 ))
  if [ "${age}" -ge "${max_age_hours}" ]; then
    log "pila abandonada ${project} (${age} h): se elimina"
    ids="$(docker ps -aq --filter "label=com.docker.compose.project=${project}")"
    [ -z "${ids}" ] || run docker rm -f ${ids} >/dev/null
    vols="$(docker volume ls -q --filter "label=com.docker.compose.project=${project}")"
    [ -z "${vols}" ] || run docker volume rm ${vols} >/dev/null
    nets="$(docker network ls -q --filter "label=com.docker.compose.project=${project}")"
    [ -z "${nets}" ] || run docker network rm ${nets} >/dev/null || true
    removed=$((removed+1))
  fi
done

# 2) Imágenes sin contenedor y caché de build antiguos (las imágenes en uso nunca se borran).
run docker image prune -af --filter "until=${image_age_hours}h" >/dev/null
run docker builder prune -af --filter "until=${image_age_hours}h" >/dev/null || true
run docker network prune -f >/dev/null || true

after="$(disk_used)"
mem_avail="$(awk '/MemAvailable/{printf "%d", $2/1024}' /proc/meminfo)"
swap_used="$(awk '/SwapTotal/{t=$2}/SwapFree/{f=$2}END{printf "%d",(t-f)/1024}' /proc/meminfo)"
status=ok; [ "${after}" -ge 90 ] && status=disco_critico
mkdir -p "${root}"
printf '{"at":"%s","dry_run":%s,"stacks_removed":%s,"disk_used_before_pct":%s,"disk_used_after_pct":%s,"mem_available_mb":%s,"swap_used_mb":%s,"status":"%s"}\n' \
  "$(date -u +%FT%TZ)" "$([ "${dry}" = 1 ] && echo true || echo false)" "${removed}" "${before}" "${after}" "${mem_avail}" "${swap_used}" "${status}" > "${root}/maintenance-status.json"
log "disco ${before}% -> ${after}% | RAM libre ${mem_avail} MB | swap ${swap_used} MB | pilas eliminadas ${removed} | ${status}"
[ "${status}" = ok ] || { log "ALERTA: disco al ${after}%, hace falta intervención manual"; exit 1; }
