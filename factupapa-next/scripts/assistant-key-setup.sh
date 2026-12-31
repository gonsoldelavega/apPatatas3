#!/usr/bin/env bash
# Crea (o rota) la clave de SOLO LECTURA del asistente. Se ejecuta en el servidor, con el usuario factupapa.
# La clave se genera al azar y se muestra UNA vez en pantalla; en el servidor solo se guarda su huella (SHA-256).
# Nunca va al repositorio ni al chat: se pega únicamente en el formulario seguro de la sesión.
# Para apagar el acceso: ./assistant-key-setup.sh --revoke   (y desplegar o reiniciar la API).
set -Eeuo pipefail
root="${STAGING_ROOT:-${HOME}/staging}"
env_file="${root}/repo/factupapa-next/infrastructure/.env"
mode="${1:-create}"
test -f "${env_file}" || { echo "No encuentro ${env_file}" >&2; exit 1; }
test "$(stat -c '%a' "${env_file}")" = "600" || { echo "El archivo de entorno no tiene permisos 600" >&2; exit 1; }

set_value() {
  local tmp; tmp="$(mktemp "$(dirname "${env_file}")/.env.assistant.XXXXXX")"
  chmod 600 "${tmp}"
  { grep -v '^ASSISTANT_READ_KEY_SHA256=' "${env_file}" || true; [ -z "$1" ] || printf "ASSISTANT_READ_KEY_SHA256='%s'\n" "$1"; } > "${tmp}"
  mv "${tmp}" "${env_file}"
}

case "${mode}" in
  --revoke)
    set_value ""
    echo "Clave eliminada. El acceso del asistente queda apagado en el próximo despliegue o reinicio de la API."
    ;;
  create|--rotate)
    if grep -q "^ASSISTANT_READ_KEY_SHA256=" "${env_file}" && [ "${mode}" != "--rotate" ]; then
      echo "Ya hay una clave. Para cambiarla: $0 --rotate   (la anterior dejará de valer)." >&2; exit 1
    fi
    key="$(head -c 48 /dev/urandom | base64 | tr -d '/+=\n' | head -c 48)"
    [ "${#key}" -ge 40 ] || { echo "No se pudo generar la clave." >&2; exit 1; }
    set_value "$(printf '%s' "${key}" | sha256sum | cut -d' ' -f1)"
    echo "Clave generada (se muestra UNA sola vez; cópiala y pégala en el formulario seguro de la sesión, nunca en el chat):"
    echo
    echo "  ${key}"
    echo
    echo "En el servidor solo queda su huella. Se activa en el próximo despliegue."
    unset key
    ;;
  *) echo "Uso: $0 [--rotate|--revoke]" >&2; exit 1 ;;
esac
