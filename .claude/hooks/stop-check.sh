#!/usr/bin/env bash
# Hook de parada: al terminar Claude, ejecuta scripts/check.sh si hay cambios sin comprobar.
# Código 0 = puede parar. Código 2 = hay fallos y Claude debe seguir (lee stderr). Máx. 3 intentos.
cd "${CLAUDE_PROJECT_DIR:-$(pwd)}" 2>/dev/null || exit 0
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0
changes="$(git status --porcelain -- factupapa-next 2>/dev/null)"
[ -z "${changes}" ] && { echo "Sin cambios en factupapa-next: nada que comprobar."; exit 0; }
key="$(printf '%s' "${changes}$(git diff HEAD -- factupapa-next 2>/dev/null | md5sum)" | md5sum | cut -c1-12)"
counter="${TMPDIR:-/tmp}/factupapa-stop-check-${key}"
tries=$(( $(cat "${counter}" 2>/dev/null || echo 0) + 1 ))
if [ "${tries}" -gt 3 ]; then echo "Tres intentos con fallos: se deja parar. Cuenta los fallos al usuario." ; exit 0; fi
echo "${tries}" > "${counter}"
if output="$(timeout 280 bash scripts/check.sh 2>&1)"; then
  echo "${output}" | tail -n 5
  exit 0
fi
{
  echo "scripts/check.sh ha fallado (intento ${tries}/3):"
  echo "${output}" | tail -n 40
  echo "Si una comprobación es errónea o no puedes alcanzar algo, no la esquives: di qué te bloquea."
} >&2
exit 2
