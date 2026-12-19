#!/usr/bin/env bash
# Configura las copias fuera del servidor. Se ejecuta UNA vez, a mano, en el VPS como "factupapa".
# Pide las claves por teclado (no se muestran ni se guardan en el repositorio ni en el historial).
# Destino: cualquier almacenamiento compatible con S3 (Cloudflare R2, Backblaze B2, Wasabi...).
# Todo se cifra en el servidor ANTES de subirlo (rclone crypt): el proveedor solo ve datos ilegibles.
set -Eeuo pipefail
bin="${HOME}/bin"; conf="${HOME}/.config/factupapa/rclone.conf"
mkdir -p "${bin}" "$(dirname "${conf}")"; chmod 700 "$(dirname "${conf}")"
export PATH="${bin}:${PATH}"
if ! command -v rclone >/dev/null; then
  echo "Instalando rclone en ${bin} (binario oficial de rclone.org)…"
  tmp="$(mktemp -d)"; ( cd "${tmp}" && curl -fsSLO https://downloads.rclone.org/rclone-current-linux-amd64.zip \
    && python3 -I -m zipfile -e rclone-current-linux-amd64.zip . && install -m 755 rclone-*-linux-amd64/rclone "${bin}/rclone" )
  rm -rf "${tmp}"
fi
rclone version | head -1
read -r -p "Endpoint S3 (R2: https://<ACCOUNT_ID>.r2.cloudflarestorage.com ; B2: https://s3.<region>.backblazeb2.com): " endpoint
read -r -p "Nombre del bucket (ya creado, privado): " bucket
read -r -p "Access key ID: " akey
read -r -s -p "Secret access key (no se ve al escribir): " skey; echo
read -r -s -p "Frase de cifrado (largo; guárdala en tu gestor de contraseñas, sin ella las copias NO se pueden recuperar): " pass1; echo
read -r -s -p "Repite la frase: " pass2; echo
[ "${pass1}" = "${pass2}" ] && [ "${#pass1}" -ge 16 ] || { echo "Las frases no coinciden o tienen menos de 16 caracteres." >&2; exit 1; }
umask 077
{
  echo "[s3raw]"; echo "type = s3"; echo "provider = Cloudflare"; echo "access_key_id = ${akey}"
  echo "secret_access_key = ${skey}"; echo "endpoint = ${endpoint}"; echo "acl = private"; echo "no_check_bucket = true"; echo "region = auto"
  echo; echo "[offsite]"; echo "type = crypt"; echo "remote = s3raw:${bucket}/factupapa"
  echo "filename_encryption = standard"; echo "password = $(rclone obscure "${pass1}")"
} > "${conf}"
chmod 600 "${conf}"
echo "prueba" > /tmp/offsite-test.txt
RCLONE_CONFIG="${conf}" rclone copyto /tmp/offsite-test.txt offsite:prueba.txt
RCLONE_CONFIG="${conf}" rclone lsf offsite: | grep -q prueba.txt && echo "OK: la subida cifrada funciona." || { echo "FALLO: no se pudo subir" >&2; exit 1; }
RCLONE_CONFIG="${conf}" rclone deletefile offsite:prueba.txt; rm -f /tmp/offsite-test.txt
echo "Listo. La copia diaria saldrá del servidor a partir de esta noche (04:00)."
