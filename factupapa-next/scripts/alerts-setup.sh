#!/usr/bin/env bash
# Activa las alertas por Telegram. Se ejecuta UNA vez, en el servidor, con el usuario factupapa.
# El token del bot se escribe por teclado (no se ve) y se guarda en ~/.config/factupapa/telegram.env
# con permisos 600. Nunca va al repositorio ni al chat.
set -Eeuo pipefail
conf="${HOME}/.config/factupapa/telegram.env"
root="${STAGING_ROOT:-${HOME}/staging}"
install -d -m 700 "${HOME}/.config/factupapa"

echo "1) En Telegram, habla con @BotFather, envía /newbot y sigue los pasos. Te dará un token."
read -r -s -p "Pega aquí el token del bot (no se verá al escribir): " token; echo
[[ "${token}" =~ ^[0-9]+:[A-Za-z0-9_-]{30,}$ ]] || { echo "Ese token no tiene el formato esperado (123456789:ABC…)." >&2; exit 1; }

echo "2) Abre tu bot en Telegram (el enlace t.me que te dio BotFather) y envíale la palabra: hola"
read -r -p "Cuando lo hayas enviado, pulsa Enter… " _

updates="$(printf 'url = "https://api.telegram.org/bot%s/getUpdates"\n' "${token}" | curl -fsS -m 20 -K - 2>/dev/null || true)"
chat="$(printf '%s' "${updates}" | grep -o '"chat":{"id":-\?[0-9]*' | tail -n 1 | grep -o -- '-\?[0-9]*$' || true)"
[ -n "${chat}" ] || { echo "No veo ningún mensaje al bot. Envíale «hola» y vuelve a ejecutar este script." >&2; exit 1; }

umask 077
printf 'TELEGRAM_BOT_TOKEN=%s\nTELEGRAM_CHAT_ID=%s\n' "${token}" "${chat}" > "${conf}"
chmod 600 "${conf}"
unset token
bash "${root}/bin/vps-alerts.sh" --test
echo "Listo. Las alertas quedan activas (comprobación cada 5 minutos)."
