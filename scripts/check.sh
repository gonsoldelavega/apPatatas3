#!/usr/bin/env bash
# Comprobación rápida de Factupapa Next (tipos + tests unitarios). Pensada para < 2 min.
# Lo largo (integración con PostgreSQL, Playwright, simulacro de recuperación) va a la auditoría de GitHub.
# Sale con 0 si todo pasa y con 1 si algo falla; el hook de parada lo traduce a código 2.
set -uo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/factupapa-next"
fail=0
run() {
  local name="$1" dir="$2"; shift 2
  if [ ! -d "${dir}/node_modules" ]; then echo "[omitido] ${name}: faltan dependencias (npm ci en ${dir#"${root}"/})"; return; fi
  local out
  if out="$(cd "${dir}" && "$@" 2>&1)"; then echo "[ok] ${name}"; else echo "[FALLA] ${name}"; printf '%s\n' "${out}" | tail -n 25; fail=1; fi
}
run "web: tipos" "${root}/apps/web" npx tsc -b --pretty false
run "web: tests" "${root}/apps/web" npx vitest run
run "api: tipos" "${root}/apps/api" npx tsc -p tsconfig.typecheck.json
run "api: tests unitarios" "${root}/apps/api" npm test --silent
if [ "${fail}" -ne 0 ]; then echo "check.sh: HAY FALLOS"; exit 1; fi
echo "check.sh: todo en orden"
