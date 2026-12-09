#!/usr/bin/env bash
# Retira de Cuentas los apuntes de prueba creados por "Usuario Demo Ficticio" (borrado suave, reversible).
# Por defecto SOLO INFORME; con CLEANUP_APPLY=1 pone deleted_at/deleted_by_name. Autorizado por el usuario.
# Se lanza con [cleanup-demo-ledger-dry] o [cleanup-demo-ledger-apply].
set -Eu
repository="${1:-${GITHUB_WORKSPACE:-}}"
apply="${CLEANUP_APPLY:-0}"
environment_file="${HOME}/staging/repo/factupapa-next/infrastructure/.env"
override_file="${HOME}/staging/docker-compose.staging.yml"
[ -n "${repository}" ] || { echo "Indica la ruta del repositorio" >&2; exit 1; }
[ -f "${environment_file}" ] || { echo "Falta el entorno privado de staging" >&2; exit 1; }
export COMPOSE_PROJECT_NAME=factupapa_staging
export COMPOSE_FILE="${repository}/factupapa-next/infrastructure/docker-compose.yml:${override_file}"
set -a
# shellcheck disable=SC1090
source "${environment_file}"
set +a
cd "${repository}/factupapa-next/infrastructure"
run_sql() {
  docker compose exec -T -e PGPASSWORD="${POSTGRES_PASSWORD}" postgres \
    psql --no-psqlrc -At -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d "${POSTGRES_DB}"
}
echo "== Apuntes de Cuentas creados por 'Usuario Demo Ficticio' (vivos) =="
run_sql <<'SQL'
select id||' | '||entry_date||' | '||kind||' | '||side||' | '||amount||' | '||concept
from shared_ledger_entries where deleted_at is null and created_by_name='Usuario Demo Ficticio' order by entry_date;
SQL
if [ "${apply}" = "1" ]; then
  echo "== Retirando (borrado suave) =="
  run_sql <<'SQL'
update shared_ledger_entries set deleted_at=now(), deleted_by_name='Limpieza autorizada'
where deleted_at is null and created_by_name='Usuario Demo Ficticio';
SQL
  echo "== Quedan vivos =="
  run_sql <<'SQL'
select count(*) from shared_ledger_entries where deleted_at is null and created_by_name='Usuario Demo Ficticio';
SQL
fi
