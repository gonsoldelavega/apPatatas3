#!/usr/bin/env bash
# Vigilancia del VPS: comprueba cada pocos minutos que la web responde, que hay disco, que las copias
# y el mantenimiento están al día y que no hay servicios caídos. Solo avisa por Telegram cuando algo
# CAMBIA (problema nuevo o recuperación), nunca repite el mismo aviso. Sin configurar no envía nada.
# Uso: vps-alerts.sh            -> una pasada de comprobación
#      vps-alerts.sh --test     -> envía un mensaje de prueba
#      vps-alerts.sh --dry-run  -> muestra qué avisaría, sin enviar ni guardar estado
set -Eeuo pipefail
root="${STAGING_ROOT:-${HOME}/staging}"
conf="${ALERTS_ENV:-${HOME}/.config/factupapa/telegram.env}"
state="${root}/alerts-state"
status="${root}/alerts-status.json"
health_url="${HEALTH_URL:-https://factupapa-next.46-62-226-95.sslip.io/api/health}"
disk_limit="${DISK_ALERT_PCT:-85}"
max_backup_hours="${BACKUP_MAX_HOURS:-30}"
web_fails_needed="${WEB_FAILS_NEEDED:-2}"
mode="${1:-run}"
install -d -m 700 "${state}"

# Variables de TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID (archivo con permisos 600, fuera del repositorio).
token=""; chat=""
if [ -f "${conf}" ]; then
  token="$(sed -n 's/^TELEGRAM_BOT_TOKEN=//p' "${conf}" | head -n 1)"
  chat="$(sed -n 's/^TELEGRAM_CHAT_ID=//p' "${conf}" | head -n 1)"
fi
configured=0; [ -n "${token}" ] && [ -n "${chat}" ] && configured=1

# El token va por stdin (-K -) para que no aparezca en la lista de procesos.
send() {
  [ "${configured}" = 1 ] || return 1
  printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "${token}" |
    curl -fsS -m 20 -K - --data-urlencode "chat_id=${chat}" --data-urlencode "text=$1" -o /dev/null 2>/dev/null
}

if [ "${mode}" = "--test" ]; then
  send "✅ FactuPapa: las alertas funcionan. Te avisaré aquí si algo falla." && echo "Mensaje de prueba enviado" ||
    { echo "No se pudo enviar (¿token o chat incorrectos?)" >&2; exit 1; }
  exit 0
fi

hours_since() { # horas desde un instante ISO UTC; 9999 si no se puede leer
  local t; t="$(date -d "$1" +%s 2>/dev/null || true)"
  [ -n "${t}" ] && echo $(( ( $(date +%s) - t ) / 3600 )) || echo 9999
}
json_field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p" "$2" 2>/dev/null | head -n 1; }

declare -A problem=()   # clave -> mensaje

# 1) Web: dos fallos seguidos (evita avisos por un reinicio breve).
if curl -fsS -m 10 "${health_url}" 2>/dev/null | grep -q '"status":"ok"'; then
  rm -f "${state}/web.fails"
else
  fails=$(( $(cat "${state}/web.fails" 2>/dev/null || echo 0) + 1 ))
  [ "${mode}" = "--dry-run" ] || echo "${fails}" > "${state}/web.fails"
  [ "${fails}" -ge "${web_fails_needed}" ] && problem[web]="🔴 La web de FactuPapa no responde (${fails} comprobaciones seguidas)."
fi

# 2) Disco.
used="$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}')"
[ "${used}" -ge "${disk_limit}" ] && problem[disco]="🟠 El disco del servidor está al ${used} % (límite ${disk_limit} %)."

# 3) Copia diaria local.
dump="$(ls -1t "${root}"/backups/daily/factupapa-daily-*.dump 2>/dev/null | head -n 1 || true)"
if [ -z "${dump}" ]; then problem[copia]="🟠 No hay ninguna copia diaria de la base de datos."
else
  age=$(( ( $(date +%s) - $(stat -c %Y "${dump}") ) / 3600 ))
  [ "${age}" -gt "${max_backup_hours}" ] && problem[copia]="🟠 La última copia de la base de datos tiene ${age} h (debería ser diaria)."
fi

# 4) Copia externa (solo si está configurada) y mantenimiento.
if [ -f "${HOME}/.config/factupapa/rclone.conf" ]; then
  f="${root}/offsite-status.json"
  if [ ! -f "${f}" ]; then problem[externa]="🟠 La copia externa (R2) nunca se ha ejecutado."
  elif [ "$(json_field status "${f}")" != "ok" ]; then problem[externa]="🟠 La última copia externa (R2) falló: $(json_field detail "${f}")"
  elif [ "$(hours_since "$(json_field at "${f}")")" -gt "${max_backup_hours}" ]; then problem[externa]="🟠 La copia externa (R2) lleva más de ${max_backup_hours} h sin ejecutarse."; fi
fi
f="${root}/maintenance-status.json"
if [ -f "${f}" ]; then
  [ "$(json_field status "${f}")" = "ok" ] || problem[mantenimiento]="🟠 El mantenimiento diario terminó con error (disco o limpieza)."
fi

# 5) Servicios de usuario caídos.
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
failed="$(systemctl --user --failed --no-legend 2>/dev/null | awk '{print $2}' | tr '\n' ' ' | sed 's/ *$//' || true)"
[ -n "${failed}" ] && problem[servicios]="🟠 Servicios caídos: ${failed}"

# Aviso solo si cambia el estado. Si no hay Telegram configurado no se guarda estado (avisará al configurarlo).
sent=0
for key in "${!problem[@]}"; do
  [ -f "${state}/${key}.on" ] && continue
  if [ "${mode}" = "--dry-run" ]; then echo "AVISARÍA: ${problem[${key}]}"; continue; fi
  if send "${problem[${key}]}"; then : > "${state}/${key}.on"; sent=$((sent + 1)); fi
done
for flag in "${state}"/*.on; do
  [ -e "${flag}" ] || continue
  key="$(basename "${flag}" .on)"
  [ -n "${problem[${key}]+x}" ] && continue
  if [ "${mode}" = "--dry-run" ]; then echo "AVISARÍA: ✅ recuperado (${key})"; continue; fi
  if send "✅ Recuperado: ${key}"; then rm -f "${flag}"; sent=$((sent + 1)); fi
done

if [ "${mode}" != "--dry-run" ]; then
  keys=""; [ "${#problem[@]}" -gt 0 ] && keys="$(printf '"%s",' "${!problem[@]}" | sed 's/,$//')"
  printf '{"at":"%s","telegram":"%s","problems":[%s],"sent":%s}\n' "$(date -u +%FT%TZ)" "$([ "${configured}" = 1 ] && echo configurado || echo sin_configurar)" "${keys}" "${sent}" > "${status}"
fi
echo "alertas: ${#problem[@]} problema(s) activo(s); telegram $([ "${configured}" = 1 ] && echo configurado || echo sin configurar)"
exit 0
