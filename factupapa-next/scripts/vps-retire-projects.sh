#!/usr/bin/env bash
# Retira del VPS proyectos ajenos a Factupapa, en tres fases. Se ejecuta a mano (no se instala).
#   inspect : solo lista lo que encuentra (no cambia nada)
#   stop    : para y desactiva el reinicio automático (reversible con `docker start`)
#   purge   : borra contenedores, volúmenes e imágenes de esos proyectos (IRREVERSIBLE)
# Patrones por defecto: keyrush daylume matchday sentinelx pocketbase. Nunca toca factupapa_*.
set -Eeuo pipefail
mode="${1:-inspect}"
patterns="${RETIRE_PATTERNS:-keyrush daylume matchday sentinelx pocketbase}"
case "${mode}" in inspect|stop|purge) ;; *) echo "Uso: $0 inspect|stop|purge" >&2; exit 1 ;; esac
matches() { # nombre de contenedor -> 0 si coincide y no es de factupapa
  case "$1" in factupapa*) return 1 ;; esac
  for p in ${patterns}; do case "$1" in *"${p}"*) return 0 ;; esac; done; return 1
}
names="$(docker ps -a --format '{{.Names}}')"
targets=""
for n in ${names}; do matches "${n}" && targets="${targets} ${n}"; done
[ -n "${targets}" ] || { echo "No hay contenedores que coincidan con: ${patterns}"; exit 0; }
echo "Contenedores afectados:"; for n in ${targets}; do docker ps -a --filter "name=^${n}\$" --format '  {{.Names}}  {{.Status}}  imagen={{.Image}}'; done
echo "Volúmenes de esos contenedores:"
for n in ${targets}; do docker inspect -f '{{range .Mounts}}{{if .Name}}  {{.Name}} {{end}}{{end}}' "${n}"; done | sort -u
echo "Servicios de usuario (systemd) que mencionan esos nombres:"
systemctl --user list-units --type=service --all --no-legend 2>/dev/null | grep -Ei "$(echo ${patterns} | tr ' ' '|')" || echo "  (ninguno)"
[ "${mode}" = inspect ] && { echo; echo "Nada cambiado. Siguiente: $0 stop"; exit 0; }
for n in ${targets}; do docker update --restart=no "${n}" >/dev/null; docker stop "${n}" >/dev/null && echo "parado: ${n}"; done
[ "${mode}" = stop ] && { echo; echo "Parados y sin reinicio automático. Para deshacer: docker start <nombre>. Para borrar: $0 purge"; exit 0; }
vols="$(for n in ${targets}; do docker inspect -f '{{range .Mounts}}{{if .Name}}{{.Name}} {{end}}{{end}}' "${n}"; done)"
images="$(for n in ${targets}; do docker inspect -f '{{.Config.Image}}' "${n}"; done | sort -u)"
for n in ${targets}; do docker rm -f "${n}" >/dev/null && echo "borrado: ${n}"; done
for v in ${vols}; do docker volume rm "${v}" >/dev/null 2>&1 && echo "volumen borrado: ${v}" || true; done
for i in ${images}; do docker image rm "${i}" >/dev/null 2>&1 && echo "imagen borrada: ${i}" || true; done
docker image prune -f >/dev/null; echo "Hecho. Disco:"; df -h "${HOME}" | tail -1
