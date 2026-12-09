#!/usr/bin/env bash
# Restaura dos apuntes de Cuentas retirados por error (borrado suave -> deleted_at = null). Se lanza con [restore-ledger-two].
set -Eu
repository="${1:-${GITHUB_WORKSPACE:-}}"
environment_file="${HOME}/staging/repo/factupapa-next/infrastructure/.env"
override_file="${HOME}/staging/docker-compose.staging.yml"
[ -f "${environment_file}" ] || { echo "Falta el entorno privado de staging" >&2; exit 1; }
export COMPOSE_PROJECT_NAME=factupapa_staging
export COMPOSE_FILE="${repository}/factupapa-next/infrastructure/docker-compose.yml:${override_file}"
set -a
# shellcheck disable=SC1090
source "${environment_file}"
set +a
cd "${repository}/factupapa-next/infrastructure"
docker compose exec -T -e PGPASSWORD="${POSTGRES_PASSWORD}" postgres \
  psql --no-psqlrc -At -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" <<'SQL'
update shared_ledger_entries set deleted_at=null, deleted_by_name=null
where id in ('7f85448b-e90c-4f39-986d-7ab0a6587e72','a756dda5-aa33-406f-bd39-693a8b60f14e');
select 'vivos: '||id||' | '||amount||' | '||concept from shared_ledger_entries
where id in ('7f85448b-e90c-4f39-986d-7ab0a6587e72','a756dda5-aa33-406f-bd39-693a8b60f14e') and deleted_at is null;
SQL
